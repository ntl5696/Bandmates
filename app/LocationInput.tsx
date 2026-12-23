"use client";

import { useEffect, useId, useRef, useState } from "react";
import Icon from "./Icon";

type Place = { id: number; name: string; detail: string; label: string; latitude: number; longitude: number };

/** A place picked from the list. The coordinates are the centre of the city, town or region. */
export type PickedPlace = { label: string; latitude: number; longitude: number };

type GeocodingResult = { id: number; name: string; admin1?: string; country?: string; latitude: number; longitude: number };

// Free place search covering cities, towns, regions and countries worldwide (GeoNames data).
// No API key needed. Only what's typed in this box is sent.
const SEARCH_URL = "https://geocoding-api.open-meteo.com/v1/search";

function toPlace(result: GeocodingResult): Place {
  // "Houston, Texas, United States"; skip the region when it repeats the name ("São Paulo, Brazil").
  const parts = [result.admin1 !== result.name ? result.admin1 : undefined, result.country].filter(Boolean) as string[];
  return { id: result.id, name: result.name, detail: parts.join(", "), label: [result.name, ...parts].join(", "), latitude: result.latitude, longitude: result.longitude };
}

type LocationInputProps = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Called when a place is picked from the list (not when text is typed). */
  onSelect?: (place: PickedPlace) => void;
  invalid?: boolean;
  describedBy?: string;
};

export default function LocationInput({ id, value, onChange, onSelect, invalid, describedBy }: LocationInputProps) {
  const listId = useId();
  const [places, setPlaces] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [query, setQuery] = useState("");
  const lastPicked = useRef("");

  // Search shortly after typing stops, and cancel searches that are out of date.
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setStatus("loading");
      try {
        const params = new URLSearchParams({ name: text, count: "8", language: "en", format: "json" });
        const response = await fetch(`${SEARCH_URL}?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`Search failed (${response.status})`);
        const data: { results?: GeocodingResult[] } = await response.json();
        // The same label can appear twice (e.g. a city and its district); show it once.
        const unique = new Map<string, Place>();
        for (const result of data.results ?? []) {
          const place = toPlace(result);
          if (!unique.has(place.label)) unique.set(place.label, place);
        }
        setPlaces([...unique.values()]);
        setActive(-1);
        setStatus("done");
      } catch (error) {
        if (controller.signal.aborted) return;
            console.error("Place search failed:", error);
        setPlaces([]);
        setStatus("error");
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);

  function type(text: string) {
    onChange(text);
    setQuery(text);
    setOpen(text.trim().length >= 2 && text !== lastPicked.current);
    if (text.trim().length < 2) { setPlaces([]); setStatus("idle"); }
  }

  function pick(place: Place) {
    lastPicked.current = place.label;
    onChange(place.label);
    onSelect?.({ label: place.label, latitude: place.latitude, longitude: place.longitude });
    setOpen(false);
    setActive(-1);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && places.length) {
      event.preventDefault();
      setOpen(true);
      setActive(index => (index + 1) % places.length);
    } else if (event.key === "ArrowUp" && places.length) {
      event.preventDefault();
      setOpen(true);
      setActive(index => (index <= 0 ? places.length - 1 : index - 1));
    } else if (event.key === "Enter" && open && active >= 0) {
      event.preventDefault();
      pick(places[active]);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    }
  }

  const showList = open && query.trim().length >= 2;
  const activeId = active >= 0 ? `${listId}-${active}` : undefined;

  return (
    <div className="location-input">
      <Icon name="pin" className="location-icon" />
      <input
        id={id}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList ? activeId : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        required
        value={value}
        onChange={event => type(event.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => { if (places.length && value !== lastPicked.current) setOpen(true); }}
        onBlur={() => setOpen(false)}
        placeholder="Start typing a city, e.g. Houston"
      />
      {showList && (
        <ul className="location-list" id={listId} role="listbox" aria-label="Matching places">
          {status === "loading" && places.length === 0 && <li className="location-note" role="presentation">Searching...</li>}
          {status === "done" && places.length === 0 && <li className="location-note" role="presentation">No places found. Check the spelling, or try a nearby city.</li>}
          {status === "error" && <li className="location-note" role="presentation">Place search is unavailable right now. Please try again in a moment.</li>}
          {places.map((place, index) => (
            <li
              key={place.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={index === active ? "location-option is-active" : "location-option"}
              // Keep focus in the input so the list doesn't close before the click lands.
              onMouseDown={event => event.preventDefault()}
              onClick={() => pick(place)}
              onMouseEnter={() => setActive(index)}
            >
              <Icon name="pin" size={16} />
              <span><strong>{place.name}</strong>{place.detail && <small>{place.detail}</small>}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
