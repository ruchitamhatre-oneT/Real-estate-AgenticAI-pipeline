"""Login, refresh-token rotation, logout, user management."""
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import (AccountLocked, Conflict, Forbidden, InvalidCredentials, NotFound,
                                 RefreshInvalid, ValidationFailed)
from app.core.ids import generate_id
from app.core.logging import get_logger
from app.core.rate_limit import check_rate_limit
from app.core.security import (create_access_token, hash_password, hash_refresh_token, needs_rehash,
                               new_refresh_token, revoke_access_token, verify_password)
from app.core.time import utcnow
from app.modules.audit import service as audit
from app.modules.auth import repository as repo
from app.modules.auth.models import ROLE_ADMIN, RefreshToken, User
from app.modules.auth.schemas import UserCreateIn, UserUpdateIn

log = get_logger(__name__)

# A refresh token used again within this many seconds after rotation is treated as a harmless race
# (two browser tabs refreshing at once), not as token theft.
_ROTATION_GRACE_SECONDS = 20
# Used to spend similar time on unknown emails (prevents user enumeration by timing).
_DUMMY_HASH = hash_password("dummy-password-for-timing")


@dataclass
class IssuedSession:
    user: User
    access_token: str
    access_ttl: int
    refresh_token: str
    refresh_ttl: int


def _issue(db: Session, user: User, family_id: int, ip: str, ua: str) -> tuple[IssuedSession, RefreshToken]:
    raw, digest = new_refresh_token()
    ttl = settings.refresh_token_days * 86400
    row = RefreshToken(user_id=user.id, family_id=family_id, token_hash=digest,
                       expires_at=utcnow() + timedelta(seconds=ttl), ip=ip[:64], user_agent=ua[:300])
    db.add(row)
    db.flush()
    access, access_ttl = create_access_token(user.id, user.role, family_id)
    return IssuedSession(user, access, access_ttl, raw, ttl), row


def login(db: Session, email: str, password: str, ip: str, ua: str) -> IssuedSession:
    email = email.lower().strip()
    check_rate_limit(f"login:ip:{ip}", settings.login_rate_per_minute)
    check_rate_limit(f"login:email:{email}", settings.login_rate_per_minute)

    user = repo.get_user_by_email(db, email)
    if not user or not user.is_active:
        verify_password(_DUMMY_HASH, password)
        log.info("login_failed", reason="unknown_or_inactive")
        raise InvalidCredentials()

    now = utcnow()
    if user.locked_until and user.locked_until > now:
        raise AccountLocked(details={"locked_until": user.locked_until.isoformat()})

    if not verify_password(user.password_hash, password):
        user.failed_attempts += 1
        if user.failed_attempts >= settings.login_max_attempts:
            user.locked_until = now + timedelta(minutes=settings.login_lock_minutes)
            user.failed_attempts = 0
            audit.record(db, actor=user, action="auth.locked", entity="user", entity_id=user.id, ip=ip)
        db.commit()
        log.info("login_failed", reason="bad_password", user_id=str(user.id))
        raise InvalidCredentials()

    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
    user.failed_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    session, _ = _issue(db, user, generate_id(), ip, ua)
    audit.record(db, actor=user, action="auth.login", entity="user", entity_id=user.id, ip=ip)
    db.commit()
    log.info("login_ok", user_id=str(user.id))
    return session


def refresh(db: Session, raw_token: str | None, ip: str, ua: str) -> IssuedSession:
    if not raw_token:
        raise RefreshInvalid()
    check_rate_limit(f"refresh:ip:{ip}", 60)
    row = repo.get_refresh_by_hash(db, hash_refresh_token(raw_token))
    now = utcnow()
    if not row:
        raise RefreshInvalid()

    if row.revoked_at is not None:
        within_grace = row.replaced_by_id is not None and (now - row.revoked_at).total_seconds() < _ROTATION_GRACE_SECONDS
        if not within_grace:
            repo.revoke_family(db, row.family_id)
            db.commit()
            log.warning("refresh_token_reuse", family_id=str(row.family_id), user_id=str(row.user_id))
            raise RefreshInvalid()
    if row.expires_at <= now:
        raise RefreshInvalid()

    user = repo.get_user(db, row.user_id)
    if not user or not user.is_active:
        repo.revoke_family(db, row.family_id)
        db.commit()
        raise RefreshInvalid()

    session, new_row = _issue(db, user, row.family_id, ip, ua)
    if row.revoked_at is None:
        row.revoked_at = now
        row.replaced_by_id = new_row.id
    db.commit()
    return session


def logout(db: Session, raw_refresh: str | None, access_payload: dict | None) -> None:
    if raw_refresh:
        row = repo.get_refresh_by_hash(db, hash_refresh_token(raw_refresh))
        if row:
            repo.revoke_family(db, row.family_id)
    if access_payload:
        revoke_access_token(access_payload["jti"], int(access_payload["exp"]))
    db.commit()


# ---------- users ----------
def _check_password(password: str) -> None:
    if len(password) < settings.password_min_length:
        raise ValidationFailed(f"Password must have at least {settings.password_min_length} characters")


def create_user(db: Session, data: UserCreateIn, actor: User | None) -> User:
    if repo.get_user_by_email(db, data.email):
        raise Conflict("A user with this email already exists")
    _check_password(data.password)
    user = User(email=data.email.lower().strip(), full_name=data.full_name.strip(), role=data.role,
                password_hash=hash_password(data.password))
    db.add(user)
    db.flush()
    audit.record(db, actor=actor, action="user.create", entity="user", entity_id=user.id,
                 after={"email": user.email, "role": user.role})
    db.commit()
    return user


def update_user(db: Session, user_id: int, data: UserUpdateIn, actor: User) -> User:
    user = repo.get_user(db, user_id)
    if not user:
        raise NotFound("User not found")
    before = {"role": user.role, "is_active": user.is_active, "full_name": user.full_name}
    removing_admin = user.role == ROLE_ADMIN and (data.role == "viewer" or data.is_active is False)
    if removing_admin and repo.count_active_admins(db) <= 1:
        raise Forbidden("At least one active admin is required")
    if data.full_name is not None:
        user.full_name = data.full_name.strip()
    if data.role is not None:
        user.role = data.role
    if data.is_active is not None:
        user.is_active = data.is_active
    if data.password:
        _check_password(data.password)
        user.password_hash = hash_password(data.password)
        user.failed_attempts = 0
        user.locked_until = None
    if data.password or data.is_active is False or data.role is not None:
        repo.revoke_all_for_user(db, user.id)  # force a new sign-in
    audit.record(db, actor=actor, action="user.update", entity="user", entity_id=user.id, before=before,
                 after={"role": user.role, "is_active": user.is_active, "full_name": user.full_name,
                        "password_changed": bool(data.password)})
    db.commit()
    return user


def change_password(db: Session, user: User, current: str, new: str) -> None:
    if not verify_password(user.password_hash, current):
        raise InvalidCredentials("Current password is wrong")
    _check_password(new)
    user.password_hash = hash_password(new)
    repo.revoke_all_for_user(db, user.id)
    audit.record(db, actor=user, action="user.change_password", entity="user", entity_id=user.id)
    db.commit()


def ensure_user(db: Session, email: str, password: str, role: str, full_name: str = "") -> bool:
    """Seed helper: creates the user only if the email does not exist. Returns True if created."""
    if repo.get_user_by_email(db, email):
        return False
    db.add(User(email=email.lower().strip(), full_name=full_name, role=role,
                password_hash=hash_password(password)))
    db.commit()
    return True
