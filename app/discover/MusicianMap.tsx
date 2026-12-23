"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { handleOf, type Profile } from "../../lib/profiles";
import { isProfileImageUrl } from "../../lib/profile-image-url";
import { initials, toneFor } from "../Avatar";

/** Everyone who picked the same city shares one pin. */
export type MapCity = { key: string; label: string; latitude: number; longitude: number; people: Profile[] };

export function groupByCity(people: Profile[]): MapCity[] {
  const cities = new Map<string, MapCity>();
  for (const person of people) {
    if (person.latitude == null || person.longitude == null) continue;
    const key = `${person.latitude.toFixed(2)},${person.longitude.toFixed(2)}`;
    const city = cities.get(key);
    if (city) city.people.push(person);
    else cities.set(key, { key, label: person.area, latitude: person.latitude, longitude: person.longitude, people: [person] });
  }
  return [...cities.values()];
}

/** The face on a city's pin: someone else with a photo if possible, then anyone with a photo, then anyone. */
function faceFor(city: MapCity, myId: string) {
  const others = city.people.filter(person => person.id !== myId);
  return others.find(person => isProfileImageUrl(person.avatar_url))
    ?? city.people.find(person => isProfileImageUrl(person.avatar_url))
    ?? others[0] ?? city.people[0];
}

/** The pin itself: a round profile picture (or initials), with how many musicians are there. */
function pinElement(city: MapCity, myId: string) {
  const person = faceFor(city, myId);
  const pin = document.createElement("span");
  pin.className = "map-face";
  const face = document.createElement("span");
  face.className = `avatar ${toneFor(person.id)}`;
  if (isProfileImageUrl(person.avatar_url)) {
    const image = document.createElement("img");
    image.src = person.avatar_url;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    face.append(image);
  } else {
    face.textContent = initials(handleOf(person));
  }
  pin.append(face);
  if (city.people.length > 1) {
    const count = document.createElement("span");
    count.className = "map-count";
    count.textContent = city.people.length > 99 ? "99+" : String(city.people.length);
    pin.append(count);
  }
  return pin;
}

// City level only: no zooming in far enough to see streets.
const MAX_ZOOM = 11;

type MusicianMapProps = {
  cities: MapCity[];
  selected: string | null;
  onSelect: (key: string) => void;
  /** The signed-in member's city, if they have one: the map starts there. */
  home: { latitude: number; longitude: number } | null;
  myId: string;
};

export default function MusicianMap({ cities, selected, onSelect, home, myId }: MusicianMapProps) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const pins = useRef<LayerGroup | null>(null);
  const leaflet = useRef<typeof import("leaflet") | null>(null);
  const placed = useRef(false);
  const [ready, setReady] = useState(false);
  const select = useRef(onSelect);
  useEffect(() => { select.current = onSelect; }, [onSelect]);

  // Leaflet needs the browser, so it is loaded here rather than at the top of the file.
  useEffect(() => {
    let cancelled = false;
    import("leaflet").then(L => {
      if (cancelled || !element.current) return;
      const reduced = document.documentElement.dataset.motion === "reduced";
      const created = L.map(element.current, {
        minZoom: 2,
        maxZoom: MAX_ZOOM,
        worldCopyJump: true,
        zoomAnimation: !reduced,
        fadeAnimation: !reduced,
        markerZoomAnimation: !reduced,
      }).setView([20, 0], 2);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: MAX_ZOOM,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(created);
      leaflet.current = L;
      map.current = created;
      pins.current = L.layerGroup().addTo(created);
      setReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      pins.current = null;
      placed.current = false;
    };
  }, []);

  // Draw a pin per city, with how many musicians are there.
  useEffect(() => {
    const L = leaflet.current;
    const layer = pins.current;
    if (!ready || !L || !layer || !map.current) return;
    layer.clearLayers();
    for (const city of cities) {
      const count = city.people.length;
      const mine = city.people.some(person => person.id === myId);
      const classes = ["map-pin", mine && "map-pin-mine", city.key === selected && "map-pin-active"].filter(Boolean).join(" ");
      const marker = L.marker([city.latitude, city.longitude], {
        icon: L.divIcon({ className: classes, html: pinElement(city, myId), iconSize: [44, 44] }),
        title: `${city.label}: ${count} ${count === 1 ? "musician" : "musicians"}`,
        alt: `${city.label}: ${count} ${count === 1 ? "musician" : "musicians"}`,
        keyboard: true,
        riseOnHover: true,
        zIndexOffset: city.key === selected ? 1000 : 0,
      });
      marker.on("click", () => select.current(city.key));
      marker.addTo(layer);
    }

    // Frame the map once: around your own city if you have one, otherwise around everyone.
    if (!placed.current && (home || cities.length)) {
      placed.current = true;
      if (home) map.current.setView([home.latitude, home.longitude], 6);
      else map.current.fitBounds(L.latLngBounds(cities.map(city => [city.latitude, city.longitude])), { padding: [40, 40], maxZoom: 6 });
    }
  }, [ready, cities, selected, home, myId]);

  return <div ref={element} className="musician-map" role="region" aria-label="Map of musicians by city" />;
}
