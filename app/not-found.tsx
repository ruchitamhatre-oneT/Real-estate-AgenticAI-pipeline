import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <h1>Page not found</h1>
      <p style={{ color: "#8b95a8" }}>The page or project you asked for does not exist.</p>
      <Link href="/overview" className="blue">
        Back to the overview
      </Link>
    </>
  );
}
