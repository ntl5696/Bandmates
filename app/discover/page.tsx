"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Icon from "../Icon";
import MusicianMap, { groupByCity } from "./MusicianMap";
import ProfileCard, { ProfileCardSkeleton } from "../ProfileCard";
import { supabase } from "../../lib/supabase";
import { useUser } from "../../lib/useUser";
import type { Profile } from "../../lib/profiles";

const display = (value: string) => value.replace(/\b\w/g, letter => letter.toUpperCase());

type View = "list" | "map";
type MapData =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; people: Profile[]; me: Pick<Profile, "latitude" | "longitude"> & { show_on_map: boolean } | null };

function mapErrorMessage(message: string) {
  return /show_on_map/.test(message) && /exist|find/.test(message)
    ? "The map isn't set up in the database yet. Run supabase/map.sql in the Supabase SQL Editor."
    : message;
}

export default function DiscoverPage() {
  const user = useUser();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [instrument, setInstrument] = useState("");
  const [location, setLocation] = useState("");
  const [status, setStatus] = useState("loading");
  const [view, setView] = useState<View>("list");
  const [mapData, setMapData] = useState<MapData | null>(null);
  const [selectedCity, setSelectedCity] = useState<string | null>(null);

  useEffect(() => {
    if (user === undefined) return;
    if (!user) return;

    let stale = false;
    supabase.from("profiles").select("*")
      .neq("id", user.id).order("updated_at", { ascending: false }).limit(50)
      .then(({ data, error }) => {
        if (stale) return;
        if (error) {
          setStatus(error.message);
          return;
        }
        setProfiles(data ?? []);
        setStatus(data?.length ? "ready" : "empty");
      });

    return () => { stale = true; };
  }, [user]);

  // Only people who turned the map on, and only once the map is opened.
  // Load the map again on coming back: someone may have been blocked, or moved.
  useEffect(() => () => setMapData(null), []);

  useEffect(() => {
    if (!user || view !== "map" || mapData) return;
    let stale = false;
    Promise.all([
      supabase.from("profiles").select("*").eq("show_on_map", true).not("latitude", "is", null).limit(2000),
      supabase.from("profiles").select("latitude, longitude, show_on_map").eq("id", user.id).maybeSingle(),
    ]).then(([people, me]) => {
      if (stale) return;
      const error = people.error ?? me.error;
      setMapData(error
        ? { status: "error", message: mapErrorMessage(error.message) }
        : { status: "ready", people: people.data ?? [], me: me.data ?? null });
    });
    return () => { stale = true; };
  }, [user, view, mapData]);

  // Quick filters: the instruments people here actually play, most common first.
  const popular = useMemo(() => {
    const counts = new Map<string, number>();
    for (const profile of profiles) for (const item of profile.instruments) counts.set(item, (counts.get(item) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([item]) => item);
  }, [profiles]);

  const filtered = useMemo(() => {
    const wantedInstrument = instrument.trim().toLowerCase();
    const wantedLocation = location.trim().toLowerCase();
    return profiles.filter(profile =>
      (!wantedInstrument || profile.instruments.some(value => value.toLowerCase().includes(wantedInstrument))) &&
      (!wantedLocation || profile.area.toLowerCase().includes(wantedLocation))
    );
  }, [profiles, instrument, location]);

  const mapCities = useMemo(() => {
    if (mapData?.status !== "ready") return [];
    const wantedInstrument = instrument.trim().toLowerCase();
    const wantedLocation = location.trim().toLowerCase();
    return groupByCity(mapData.people.filter(profile =>
      (!wantedInstrument || profile.instruments.some(value => value.toLowerCase().includes(wantedInstrument))) &&
      (!wantedLocation || profile.area.toLowerCase().includes(wantedLocation))
    ));
  }, [mapData, instrument, location]);
  const city = mapCities.find(item => item.key === selectedCity) ?? null;
  const cityPeople = city?.people.filter(person => person.id !== user?.id) ?? [];
  const mapMusicians = mapCities.reduce((total, item) => total + item.people.filter(person => person.id !== user?.id).length, 0);

  if (user === null) {
    return (
      <section className="gated-state">
        <span className="badge"><Icon name="sparkle" size={14} /> Your people are here</span>
        <h1>Find your next <span>collaboration.</span></h1>
        <p>Sign in to browse musicians from every corner of the world.</p>
        <Link className="button button-primary" href="/login">Sign in to discover <Icon name="arrow-right" /></Link>
      </section>
    );
  }

  const filtering = Boolean(instrument.trim() || location.trim());

  return (
    <section className="discover-page">
      <div className="page-heading">
        <div><h1>Discover</h1><p>Meet musicians who are ready to make something together.</p></div>
        <Link className="button button-outline button-sm" href="/profile"><Icon name="edit" size={16} /> Edit my profile</Link>
      </div>

      <div className="search-bar" role="search">
        <label className="search-field">
          <Icon name="search" />
          <span className="visually-hidden">Instrument</span>
          <input value={instrument} onChange={event => setInstrument(event.target.value)} placeholder="Search instruments: guitar, vocals..." />
        </label>
        <span className="search-divider" aria-hidden="true" />
        <label className="search-field">
          <Icon name="pin" />
          <span className="visually-hidden">Location</span>
          <input value={location} onChange={event => setLocation(event.target.value)} placeholder="Anywhere" />
        </label>
        {filtering && <button type="button" className="icon-button" onClick={() => { setInstrument(""); setLocation(""); }} aria-label="Clear filters" title="Clear filters"><Icon name="x" /></button>}
      </div>

      <div className="friends-tabs view-switch" role="group" aria-label="Show musicians as">
        <button type="button" className="friends-tab" aria-pressed={view === "list"} onClick={() => setView("list")}><Icon name="grid" size={16} /> List</button>
        <button type="button" className="friends-tab" aria-pressed={view === "map"} onClick={() => setView("map")}><Icon name="pin" size={16} /> Map</button>
      </div>

      {popular.length > 0 && (
        <div className="chip-row" role="group" aria-label="Filter by instrument">
          <button type="button" className="chip" aria-pressed={!instrument} onClick={() => setInstrument("")}>All</button>
          {popular.map(item => (
            <button type="button" className="chip" key={item} aria-pressed={instrument.trim().toLowerCase() === item.toLowerCase()} onClick={() => setInstrument(item)}>{display(item)}</button>
          ))}
        </div>
      )}

      {view === "map" && user && (
        <div className="map-view">
          {mapData?.status === "ready" && !(mapData.me?.show_on_map && mapData.me.latitude != null) && (
            <p className="map-note">
              <Icon name="info" size={16} />
              {mapData.me?.show_on_map
                ? <span>You&apos;re not on the map yet: pick your city from the list on <Link href="/profile">your profile</Link> again so we know where it is.</span>
                : <span>You&apos;re not on the map. Turn on <strong>Show my city on the map</strong> in <Link href="/profile">your profile</Link> to appear here.</span>}
            </p>
          )}
          {mapData?.status === "error"
            ? <p className="error-state" role="alert">Couldn&apos;t load the map: {mapData.message}</p>
            : (
              <MusicianMap
                cities={mapCities}
                selected={city?.key ?? null}
                onSelect={setSelectedCity}
                home={mapData?.status === "ready" && mapData.me?.latitude != null && mapData.me.longitude != null ? { latitude: mapData.me.latitude, longitude: mapData.me.longitude } : null}
                myId={user.id}
              />
            )}
          <p className="map-privacy">Pins show cities, never addresses. Only musicians who turn the map on appear here.</p>
          <p className="visually-hidden" role="status">{mapData?.status === "loading" || !mapData ? "Loading the map..." : mapData.status === "ready" ? `${mapMusicians} ${mapMusicians === 1 ? "musician" : "musicians"} on the map` : ""}</p>

          {city ? (
            <>
              <div className="results-heading">
                <h2>{city.label}</h2>
                <span className="map-city-meta">{cityPeople.length} {cityPeople.length === 1 ? "musician" : "musicians"} <button type="button" className="button button-ghost button-sm" onClick={() => setSelectedCity(null)}><Icon name="x" size={14} /> Close</button></span>
              </div>
              {cityPeople.length
                ? <div className="musician-grid">{cityPeople.map(profile => <ProfileCard key={profile.id} profile={profile} />)}</div>
                : <div className="empty-state"><h3>Just you here so far</h3><p>Nobody else in {city.label.split(",")[0]} is on the map yet.</p></div>}
            </>
          ) : mapData?.status === "ready" && (
            <p className="map-hint">{mapMusicians ? "Pick a pin to see who plays there." : filtering ? "Nobody on the map matches those filters." : "Nobody's on the map yet. Be the first."}</p>
          )}
        </div>
      )}

      {view === "list" && <>
      <div className="results-heading">
        <h2>{filtering ? "Matches" : "Musicians to meet"}</h2>
        {status === "ready" && <span>{filtered.length} {filtered.length === 1 ? "musician" : "musicians"}</span>}
      </div>
      {status === "loading" && (
        <>
          <p className="visually-hidden" role="status">Finding your people...</p>
          <div className="musician-grid">{Array.from({ length: 6 }, (_, index) => <ProfileCardSkeleton key={index} />)}</div>
        </>
      )}
      {status !== "loading" && status !== "ready" && status !== "empty" && <p className="error-state" role="alert">Couldn&apos;t load musicians: {status}</p>}
      {status === "empty" && <div className="empty-state"><span className="empty-icon" aria-hidden="true"><Icon name="music" size={22} /></span><h3>You&apos;re early. That&apos;s exciting.</h3><p>No musician profiles yet. Add yours and be one of the first to find a collaborator.</p><Link className="button button-primary button-sm" href="/profile">Create your profile</Link></div>}
      {status === "ready" && filtered.length === 0 && <div className="empty-state"><span className="empty-icon" aria-hidden="true"><Icon name="search" size={22} /></span><h3>No matches yet</h3><p>Try a different instrument or location.</p></div>}
      {filtered.length > 0 && <div className="musician-grid">{filtered.map(profile => <ProfileCard key={profile.id} profile={profile} />)}</div>}
      </>}
    </section>
  );
}
