import HeroActions, { JoinButton } from "./HeroActions";
import HeroInstruments from "./HeroInstruments";
import Icon, { type IconName } from "./Icon";

const steps: { number: string; icon: IconName; title: string; copy: string }[] = [
  { number: "01", icon: "user", title: "Build your profile", copy: "Show people what you play, what you love, and what you want to make." },
  { number: "02", icon: "compass", title: "Find your sound", copy: "Meet musicians by instrument, genre, and wherever you call home." },
  { number: "03", icon: "music", title: "Make something", copy: "Reach out, trade ideas, and take that first step toward your next project." },
];

const genres = ["indie", "jazz", "hiphop", "metal", "soul", "folk", "electronic", "punk", "rnb", "country"];

export default function Home() {
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="badge"><span className="pulse-dot" /> Your next bandmate is out there</span>
          <h1>Good music starts with <span>good people.</span></h1>
          <p className="hero-description">
            Find your people, wherever you are. Meet musicians around the world who share your sound, your ambition, and your love of making music.
          </p>
          <HeroActions />
          <div className="hero-note"><span className="avatar-stack" aria-hidden="true"><i>M</i><i>J</i><i>A</i></span><span>Made for musicians, everywhere.</span></div>
        </div>
        <HeroInstruments />
      </section>

      <section className="intro-strip" aria-label="Every sound is welcome">
        <p>From first jam to forever band</p>
        <ul className="genre-cloud">{genres.map(genre => <li key={genre}>#{genre}</li>)}</ul>
      </section>

      <section className="steps-section">
        <div className="section-heading">
          <span className="eyebrow">How it works</span>
          <h2>Make room for<br />a little <span>chemistry.</span></h2>
        </div>
        <div className="steps-grid">
          {steps.map(step => (
            <article className="step-card" key={step.number}>
              <span className="step-icon" aria-hidden="true"><Icon name={step.icon} size={22} /></span><span className="step-number">Step {step.number}</span>
              <h3>{step.title}</h3>
              <p>{step.copy}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="closing-cta">
        <div><span className="eyebrow">The first note is yours</span><h2>Let&apos;s make something<br />that sounds like <em>you.</em></h2></div>
        <JoinButton />
      </section>
    </>
  );
}