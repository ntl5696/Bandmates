import Link from "next/link";
import Avatar, { Cover, toneFor } from "./Avatar";
import Icon from "./Icon";
import { handleOf, profileHref, realNameOf, type Profile } from "../lib/profiles";

export default function ProfileCard({ profile, preview = false }: { profile: Profile; preview?: boolean }) {
  return (
    <article className={`musician-card ${toneFor(profile.id)}`}>
      <Cover className="card-cover" src={profile.banner_url} />
      <div className="card-body">
        <div className="card-identity">
          <Avatar name={handleOf(profile)} seed={profile.id} src={profile.avatar_url} size="lg" />
          {profile.clip_url && (
            <a className="icon-button card-listen" href={profile.clip_url} target="_blank" rel="noopener noreferrer" aria-label={`Listen to ${profile.name} (opens in a new tab)`} title="Listen">
              <Icon name="play" size={16} />
            </a>
          )}
        </div>
        <h2>{handleOf(profile)}</h2>
        {realNameOf(profile) && <p className="card-real-name">{realNameOf(profile)}</p>}
        <p className="musician-location"><Icon name="pin" size={14} /> {profile.area}</p>
        {profile.instruments.length > 0 && <div className="tag-row">{profile.instruments.map(item => <span className="tag" key={item}>{item}</span>)}</div>}
        {profile.genres.length > 0 && <p className="hashtags">{profile.genres.map(genre => <span key={genre}>#{genre.replace(/\s+/g, "")}</span>)}</p>}
        {profile.looking_for && <p className="musician-looking">{profile.looking_for}</p>}
        <div className="musician-card-bottom">
          {preview ? (
            <span className="card-caption">This is how others see you</span>
          ) : (
            <Link className="button button-soft button-sm button-block" href={profileHref(profile)} aria-label={`View ${profile.name}'s profile`}>View profile</Link>
          )}
        </div>
      </div>
    </article>
  );
}

export function ProfileCardSkeleton() {
  return (
    <div className="musician-card skeleton-card" aria-hidden="true">
      <div className="card-cover" />
      <div className="card-body">
        <span className="skeleton skeleton-avatar" />
        <span className="skeleton skeleton-line" style={{ width: "55%" }} />
        <span className="skeleton skeleton-line" style={{ width: "35%" }} />
        <span className="skeleton skeleton-line" style={{ width: "80%", marginTop: 18 }} />
        <span className="skeleton skeleton-line" style={{ width: "65%" }} />
      </div>
    </div>
  );
}
