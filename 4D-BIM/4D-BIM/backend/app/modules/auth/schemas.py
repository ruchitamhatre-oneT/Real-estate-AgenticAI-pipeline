from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field

from app.core.schemas import Id, Schema


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)


class UserOut(Schema):
    id: Id
    email: str
    full_name: str
    role: str
    is_active: bool
    last_login_at: datetime | None = None
    created_at: datetime | None = None


class SessionOut(BaseModel):
    user: UserOut
    access_expires_in: int


class UserCreateIn(BaseModel):
    email: EmailStr
    full_name: str = Field(default="", max_length=200)
    role: Literal["admin", "viewer"] = "viewer"
    password: str = Field(min_length=8, max_length=200)


class UserUpdateIn(BaseModel):
    full_name: str | None = Field(default=None, max_length=200)
    role: Literal["admin", "viewer"] | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=8, max_length=200)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=8, max_length=200)
