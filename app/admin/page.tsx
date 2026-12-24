"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Avatar, { Cover, toneFor } from "../Avatar";
import Icon from "../Icon";
import PostReports from "./PostReports";
import { deleteUnusedImage } from "../../lib/profile-images";
import { handleOf, profileHref, type Profile } from "../../lib/profiles";
import { supabase } from "../../lib/supabase";
import { useUser } from "../../lib/useUser";

type Report = { id: string; profile_id: string; reason: string; details: string; created_at: string };

const reasonLabels: Record<string, string> = {
  inappropriate_photo: "Inappropriate picture or banner",
  offensive_text: "Offensive name or text",
  spam_or_fake: "Spam or fake profile",
  impersonation: "Pretending to be someone else",
  other: "Something else",
};

export default function AdminPage() {
  const user = useUser();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [profiles, setProfiles] = useState<Map<string, Profile>>(new Map());
  const [status, setStatus] = useState("loading");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("profile_reports").select("id,profile_id,reason,details,created_at").eq("status", "open").order("created_at");
    if (error) {
      setStatus(error.message);
      return;
    }
    const ids = [...new Set((data ?? []).map(report => report.profile_id))];
    const { data: profileRows, error: profileError } = ids.length ? await supabase.from("profiles").select("*").in("id", ids) : { data: [], error: null };
    if (profileError) {
      setStatus(profileError.message);
      return;
    }
    setReports(data ?? []);
    setProfiles(new Map((profileRows ?? []).map((profile: Profile) => [profile.id, profile])));
    setStatus("ready");
  }, []);

  useEffect(() => {
    if (!user) return;
    let stale = false;
    supabase.from("admins").select("user_id").eq("user_id", user.id).maybeSingle().then(({ data }) => {
      if (stale) return;
      setIsAdmin(Boolean(data));
      if (data) void load();
    });
    return () => { stale = true; };
  }, [user, load]);

  async function closeReports(profileId: string, outcome: "dismissed" | "actioned") {
    setBusy(profileId);
    const { error } = await supabase.from("profile_reports").update({ status: outcome, reviewed_at: new Date().toISOString() }).eq("profile_id", profileId).eq("status", "open");
    setBusy("");
    if (error) setNote(`Couldn't update the reports: ${error.message}`);
    else {
      setNote(outcome === "dismissed" ? "Reports dismissed." : "Marked as handled.");
      await load();
    }
  }

  async function removePicture(profile: Profile, field: "avatar_url" | "banner_url") {
    setBusy(profile.id);
    const url = profile[field];
    const { error } = await supabase.from("profiles").update({ [field]: null }).eq("id", profile.id);
    if (!error) await deleteUnusedImage(url, []);
    setBusy("");
    if (error) setNote(`Couldn't remove it: ${error.message}`);
    else {
      setNote(field === "avatar_url" ? "Profile picture removed." : "Banner removed.");
      await load();
    }
  }

  if (user === null) return <section className="gated-state"><h1>Sign in <span>first.</span></h1><Link className="button button-primary" href="/login">Sign in</Link></section>;
  if (user === undefined || isAdmin === null) return <p className="page-loading" role="status">Loading...</p>;
  if (!isAdmin) return <section className="empty-state not-found"><span className="empty-icon" aria-hidden="true"><Icon name="shield" size={22} /></span><h1>Admins only</h1><p>This page is for reviewing reports.</p><Link className="button button-primary button-sm" href="/discover">Back to discover</Link></section>;

  const byProfile = new Map<string, Report[]>();
  for (const report of reports) byProfile.set(report.profile_id, [...(byProfile.get(report.profile_id) ?? []), report]);

  return (
    <section className="settings-page admin-page">
      <div className="page-heading">
        <div><h1>Reports</h1><p>Profiles and posts members have reported. Remove anything that breaks the rules, then mark it handled.</p></div>
      </div>
      <p className="form-note" role="status" aria-live="polite">{note}</p>
      {status === "loading" && <p className="page-loading" role="status">Loading reports...</p>}
      {status !== "loading" && status !== "ready" && <p className="error-state" role="alert">Couldn&apos;t load reports: {status}</p>}
      {status === "ready" && byProfile.size === 0 && <div className="empty-state"><span className="empty-icon" aria-hidden="true"><Icon name="check" size={22} /></span><h3>All clear</h3><p>No open reports right now.</p></div>}
      <div className="admin-list">
        {[...byProfile.entries()].map(([profileId, profileReports]) => {
          const profile = profiles.get(profileId);
          if (!profile) return null;
          return (
            <article key={profileId} className={`admin-card ${toneFor(profile.id)}`}>
              <Cover className="admin-cover" src={profile.banner_url} />
              <div className="admin-body">
                <div className="admin-who">
                  <Avatar name={handleOf(profile)} seed={profile.id} src={profile.avatar_url} size="lg" />
                  <div>
                    <h2><Link href={profileHref(profile)}>{handleOf(profile)}</Link></h2>
                    {profile.name && <p className="card-real-name">{profile.name}</p>}
                    <p className="musician-location"><Icon name="pin" size={14} /> {profile.area}</p>
                  </div>
                  <span className="admin-count">{profileReports.length} {profileReports.length === 1 ? "report" : "reports"}</span>
                </div>
                {profile.looking_for && <p className="admin-text">&ldquo;{profile.looking_for}&rdquo;</p>}
                <ul className="admin-reports">
                  {profileReports.map(report => (
                    <li key={report.id}>
                      <strong>{reasonLabels[report.reason] ?? report.reason}</strong>
                      <time dateTime={report.created_at}>{new Date(report.created_at).toLocaleDateString()}</time>
                      {report.details && <p>{report.details}</p>}
                    </li>
                  ))}
                </ul>
                <div className="admin-actions">
                  {profile.avatar_url && <button type="button" className="button button-outline button-sm" disabled={busy === profileId} onClick={() => removePicture(profile, "avatar_url")}><Icon name="trash" size={16} /> Remove picture</button>}
                  {profile.banner_url && <button type="button" className="button button-outline button-sm" disabled={busy === profileId} onClick={() => removePicture(profile, "banner_url")}><Icon name="trash" size={16} /> Remove banner</button>}
                  <button type="button" className="button button-primary button-sm" disabled={busy === profileId} onClick={() => closeReports(profileId, "actioned")}><Icon name="check" size={16} /> Mark handled</button>
                  <button type="button" className="button button-ghost button-sm" disabled={busy === profileId} onClick={() => closeReports(profileId, "dismissed")}>Dismiss</button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <PostReports />
    </section>
  );
}
