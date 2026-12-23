import Icon from "../Icon";
import Link from "next/link";
import SignIn from "../SignIn";

export default function LoginPage() {
  return (
    <section className="auth-page">
      <div className="auth-art">
        <span className="eyebrow">WELCOME TO YOUR SCENE</span>
        <h1>There&apos;s a<br />whole world<br />waiting to <span>jam.</span></h1>
        <p>Find collaborators who get your sound, wherever they are.</p>
        <div className="auth-sticker" aria-hidden="true"><span>MAKE</span><strong>NOISE</strong><span>TOGETHER</span></div>
      </div>
      <div className="auth-card">
        <Link className="back-link" href="/"><Icon name="arrow-left" size={16} /> Back home</Link>
        <span className="eyebrow">YOUR NEXT CHAPTER STARTS HERE</span>
        <SignIn />
        <div className="auth-privacy"><span aria-hidden="true">+</span> Your sign-in is handled by Supabase Auth.</div>
      </div>
    </section>
  );
}
