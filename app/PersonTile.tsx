import Link from "next/link";
import type { ReactNode } from "react";
import Avatar, { toneFor } from "./Avatar";
import Icon from "./Icon";
import { handleOf, profileHref, realNameOf, type Profile } from "../lib/profiles";

type PersonTileProps = {
  profile: Profile;
  /** Short lines under the name, such as distance and mutual friends. Empty ones are skipped. */
  details?: (string | undefined)[];
  /** A note in their own words, such as the message sent with a friend request. */
  quote?: string;
  /** Buttons, stacked at the bottom of the tile. */
  actions?: ReactNode;
  /** Shows a small x in the corner, like "remove suggestion" on a social feed. */
  onDismiss?: () => void;
};

/** A compact tile for a person: picture, name, city, and what you can do. */
export default function PersonTile({ profile, details = [], quote, actions, onDismiss }: PersonTileProps) {
  const lines = details.filter(Boolean);
  return (
    <article className={`person-tile ${toneFor(profile.id)}`}>
      {onDismiss && (
        <button type="button" className="icon-button person-dismiss" onClick={onDismiss} aria-label={`Remove ${profile.name} from suggestions`} title="Remove suggestion">
          <Icon name="x" size={16} />
        </button>
      )}
      <Link className="person-identity" href={profileHref(profile)}>
        <Avatar name={handleOf(profile)} seed={profile.id} src={profile.avatar_url} size="lg" />
        <strong>{handleOf(profile)}</strong>
        {realNameOf(profile) && <small className="person-real-name">{realNameOf(profile)}</small>}
      </Link>
      <p className="person-area"><Icon name="pin" size={13} /> {profile.area}</p>
      {profile.instruments.length > 0 && <p className="person-plays">{profile.instruments.slice(0, 3).join(" · ")}</p>}
      {lines.length > 0 && <p className="person-details">{lines.join(" · ")}</p>}
      {quote && <blockquote className="person-quote">{quote}</blockquote>}
      {actions && <div className="person-actions">{actions}</div>}
    </article>
  );
}

export function PersonTileSkeleton() {
  return (
    <div className="person-tile" aria-hidden="true">
      <span className="skeleton skeleton-avatar person-skeleton-avatar" />
      <span className="skeleton skeleton-line" style={{ width: "60%" }} />
      <span className="skeleton skeleton-line" style={{ width: "45%" }} />
      <span className="skeleton skeleton-line" style={{ width: "100%", height: 34, marginTop: 14 }} />
    </div>
  );
}
