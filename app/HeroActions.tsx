"use client";

import Link from "next/link";
import Icon from "./Icon";
import { useUser } from "../lib/useUser";

export default function HeroActions() {
  const user = useUser();
  return (
    <div className="hero-actions">
      <Link className="button button-primary" href="/discover">Find your bandmates <Icon name="arrow-right" /></Link>
      {/* Only for people who aren't signed in; hidden while the sign-in check is still running. */}
      {user === null && <Link className="button button-ghost hero-sign-in" href="/login">I already have an account</Link>}
    </div>
  );
}

/** The button at the bottom of the home page: signing up for visitors, Discover for members. */
export function JoinButton() {
  const user = useUser();
  return <Link className="button button-dark" href={user ? "/discover" : "/login"}>Join Bandmates <Icon name="arrow-right" /></Link>;
}
