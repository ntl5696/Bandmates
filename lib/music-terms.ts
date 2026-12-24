// The only instruments and genres people can add to a profile.
// To allow something new, add it here (lowercase). Aliases map other ways
// of writing a term to the name we store.

export type MusicTermKind = "instrument" | "genre";

/** The ones shown as checkboxes; everything else is found by typing. */
export const COMMON_INSTRUMENTS = ["vocals", "guitar", "bass", "drums", "keys", "piano", "violin", "saxophone", "trumpet", "production"];
export const COMMON_GENRES = ["rock", "indie", "pop", "jazz", "soul", "r&b", "hip hop", "electronic", "folk", "metal", "punk", "country"];

const instruments = [
  // Voice
  "vocals", "backing vocals", "rap", "beatboxing", "choir",
  // Guitars & strings
  "guitar", "acoustic guitar", "electric guitar", "classical guitar", "12-string guitar", "baritone guitar",
  "bass", "bass guitar", "upright bass", "double bass", "fretless bass",
  "violin", "viola", "cello", "fiddle", "harp", "mandolin", "banjo", "ukulele", "lap steel", "pedal steel",
  "dobro", "resonator guitar", "sitar", "oud", "bouzouki", "balalaika", "koto", "shamisen", "erhu", "guzheng",
  "pipa", "charango", "cavaquinho", "lute", "zither", "dulcimer", "hammered dulcimer", "autoharp", "lyre",
  // Keys
  "keys", "keyboard", "piano", "electric piano", "rhodes", "organ", "hammond organ", "synthesizer",
  "modular synth", "keytar", "accordion", "concertina", "harpsichord", "melodica", "celesta",
  // Drums & percussion
  "drums", "percussion", "electronic drums", "drum machine", "cajon", "congas", "bongos", "djembe", "tabla",
  "timpani", "marimba", "xylophone", "vibraphone", "glockenspiel", "steelpan", "tambourine", "cowbell",
  "handpan", "hang drum", "washboard", "triangle", "taiko", "bodhran", "darbuka", "kalimba", "mbira",
  // Woodwinds
  "flute", "piccolo", "recorder", "clarinet", "bass clarinet", "oboe", "english horn", "bassoon",
  "saxophone", "alto saxophone", "tenor saxophone", "soprano saxophone", "baritone saxophone",
  "harmonica", "bagpipes", "tin whistle", "pan flute", "shakuhachi", "didgeridoo", "duduk", "ocarina",
  // Brass
  "trumpet", "cornet", "flugelhorn", "trombone", "bass trombone", "french horn", "tuba", "euphonium", "sousaphone",
  // Electronic & studio
  "production", "beatmaking", "dj", "turntables", "sampler", "mpc", "launchpad", "loop station",
  "mixing", "mastering", "sound engineering", "theremin",
  // Writing & leading
  "songwriting", "lyrics", "composing", "arranging", "conducting",
  // Fun
  "kazoo", "spoons", "musical saw", "jaw harp",
];

const genres = [
  // Rock
  "rock", "indie", "indie rock", "alternative", "alternative rock", "classic rock", "hard rock", "soft rock",
  "garage rock", "surf rock", "psychedelic rock", "prog rock", "art rock", "glam rock", "stoner rock", "space rock",
  "grunge", "britpop", "krautrock", "math rock", "post-rock", "noise rock", "shoegaze", "dream pop", "slowcore",
  "blues rock", "folk rock", "southern rock", "yacht rock", "rock and roll", "rockabilly", "psychobilly", "jam band",
  "funk rock", "rap rock",
  // Punk & hardcore
  "punk", "pop punk", "post-punk", "hardcore", "hardcore punk", "post-hardcore", "emo", "screamo", "skate punk",
  "ska punk", "folk punk", "crust punk", "street punk", "horror punk", "garage punk", "riot grrrl", "oi",
  // Metal
  "metal", "heavy metal", "thrash metal", "death metal", "black metal", "doom metal", "sludge metal", "power metal",
  "progressive metal", "symphonic metal", "folk metal", "viking metal", "gothic metal", "industrial metal",
  "groove metal", "speed metal", "glam metal", "nu metal", "metalcore", "deathcore", "mathcore", "grindcore",
  "djent", "post-metal", "blackgaze", "rap metal",
  // Pop
  "pop", "indie pop", "synthpop", "electropop", "dance pop", "bedroom pop", "hyperpop", "art pop", "k-pop", "j-pop",
  "c-pop", "mandopop", "cantopop", "city pop", "europop", "teen pop", "power pop", "chamber pop", "baroque pop",
  // Hip hop & R&B
  "hip hop", "rap", "boom bap", "trap", "drill", "uk drill", "grime", "conscious hip hop", "jazz rap", "gangsta rap",
  "cloud rap", "emo rap", "phonk", "lo-fi hip hop", "jazz hop", "chillhop", "g-funk", "crunk", "bounce", "hyphy",
  "horrorcore", "rage", "r&b", "contemporary r&b", "neo-soul", "soul", "motown", "funk", "new jack swing",
  "quiet storm", "doo-wop", "gospel",
  // Electronic
  "electronic", "edm", "house", "deep house", "tech house", "progressive house", "acid house", "electro house",
  "french house", "afro house", "techno", "minimal techno", "dub techno", "trance", "psytrance", "drum and bass",
  "liquid drum and bass", "neurofunk", "jungle", "dubstep", "riddim", "future bass", "uk garage", "uk funky",
  "breakbeat", "idm", "glitch", "electro", "ebm", "industrial", "synthwave", "darkwave", "coldwave", "chillwave",
  "vaporwave", "chiptune", "hardstyle", "gabber", "eurodance", "italo disco", "disco", "nu-disco", "footwork",
  "moombahton", "bass music", "ambient", "dark ambient", "drone", "downtempo", "trip hop", "lo-fi", "chill out",
  "balearic", "new age", "big beat",
  // Jazz & blues
  "jazz", "swing", "big band", "bebop", "hard bop", "cool jazz", "free jazz", "jazz fusion", "smooth jazz",
  "latin jazz", "acid jazz", "gypsy jazz", "vocal jazz", "dixieland", "ragtime", "blues", "delta blues",
  "chicago blues", "electric blues",
  // Folk, country & roots
  "folk", "indie folk", "freak folk", "anti-folk", "singer-songwriter", "acoustic", "country", "alt-country",
  "country pop", "outlaw country", "honky tonk", "western swing", "bluegrass", "americana", "celtic", "zydeco",
  "cajun", "polka", "klezmer", "sea shanty",
  // Latin
  "latin", "reggaeton", "salsa", "bachata", "merengue", "cumbia", "bossa nova", "samba", "mpb", "tango",
  "flamenco", "mariachi", "banda", "norteño", "corridos", "regional mexican", "son cubano", "baile funk", "latin pop",
  // Caribbean & African
  "reggae", "dub", "dancehall", "ska", "rocksteady", "calypso", "soca", "afrobeat", "afrobeats", "amapiano",
  "highlife", "soukous", "gqom", "kwaito", "kuduro", "rai", "gnawa",
  // World
  "world", "bhangra", "bollywood", "qawwali", "carnatic", "hindustani", "ghazal", "arabic", "turkish", "persian",
  "fado", "chanson", "enka", "trot", "opm", "dangdut", "schlager",
  // Classical & stage
  "classical", "baroque", "romantic", "opera", "contemporary classical", "minimalism", "choral", "chamber music",
  "film score", "soundtrack", "video game music", "musical theatre", "cabaret", "a cappella", "barbershop",
  // Other
  "experimental", "avant-garde", "noise", "instrumental", "worship", "christian", "lounge", "exotica",
  "spoken word", "comedy", "children's music", "march",
];

const aliases: Record<MusicTermKind, Record<string, string>> = {
  instrument: {
    singer: "vocals", singing: "vocals", vocalist: "vocals", voice: "vocals", vox: "vocals", "lead vocals": "vocals",
    rapper: "rap", rapping: "rap", mc: "rap", emcee: "rap", beatbox: "beatboxing", beatboxer: "beatboxing",
    guitarist: "guitar", "lead guitar": "guitar", "rhythm guitar": "guitar", "acoustic": "acoustic guitar",
    bassist: "bass", "electric bass": "bass guitar", contrabass: "double bass",
    drummer: "drums", drum: "drums", "drum kit": "drums", "drum set": "drums", percussionist: "percussion",
    pianist: "piano", keyboardist: "keys", keyboards: "keyboard", synth: "synthesizer", synths: "synthesizer",
    organist: "organ", violinist: "violin", violist: "viola", cellist: "cello", fiddler: "fiddle", harpist: "harp",
    uke: "ukulele", banjoist: "banjo", sax: "saxophone", saxophonist: "saxophone", "alto sax": "alto saxophone",
    "tenor sax": "tenor saxophone", "soprano sax": "soprano saxophone", "bari sax": "baritone saxophone",
    flautist: "flute", flutist: "flute", clarinetist: "clarinet", trumpeter: "trumpet", trombonist: "trombone",
    horn: "french horn", "steel drums": "steelpan", "steel pan": "steelpan",
    producer: "production", "music production": "production", "beat making": "beatmaking", beatmaker: "beatmaking",
    deejay: "dj", "disc jockey": "dj", turntablism: "turntables", "audio engineering": "sound engineering",
    "sound engineer": "sound engineering", engineer: "sound engineering", songwriter: "songwriting",
    lyricist: "lyrics", composer: "composing", composition: "composing", arranger: "arranging", conductor: "conducting",
  },
  genre: {
    "hip-hop": "hip hop", rnb: "r&b", "r and b": "r&b", "rhythm and blues": "r&b", "rock n roll": "rock and roll",
    "rock & roll": "rock and roll", dnb: "drum and bass", "d&b": "drum and bass", "drum n bass": "drum and bass",
    "drum & bass": "drum and bass", "liquid dnb": "liquid drum and bass", "alt rock": "alternative rock",
    "alt": "alternative", prog: "prog rock", "progressive rock": "prog rock", psych: "psychedelic rock",
    "psychedelic": "psychedelic rock", "lofi": "lo-fi", "lo fi": "lo-fi", "lofi hip hop": "lo-fi hip hop",
    kpop: "k-pop", jpop: "j-pop", cpop: "c-pop", "synth pop": "synthpop", "synth-pop": "synthpop",
    "post punk": "post-punk", "post rock": "post-rock", "post hardcore": "post-hardcore", "neo soul": "neo-soul",
    "nu disco": "nu-disco", "trip-hop": "trip hop", "electronica": "electronic", dance: "edm", "garage": "uk garage",
    "musical theater": "musical theatre", musicals: "musical theatre", "film music": "film score",
    "game music": "video game music", "vgm": "video game music", "country music": "country", "classical music": "classical",
    "metal core": "metalcore", "death core": "deathcore", "doo wop": "doo-wop", "singer songwriter": "singer-songwriter",
    "afro beats": "afrobeats", "afro beat": "afrobeat", "bossanova": "bossa nova", "acapella": "a cappella",
    "a capella": "a cappella", "gospel music": "gospel", "worship music": "worship", "christian rock": "christian",
  },
};

const lists: Record<MusicTermKind, string[]> = { instrument: instruments, genre: genres };

/** Comparison key: "Hip-Hop", "hip hop" and "HIPHOP" all become "hiphop"; "R&B" becomes "randb". */
function key(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
}

type Entry = { key: string; name: string };
const indexes = Object.fromEntries((Object.keys(lists) as MusicTermKind[]).map(kind => {
  const entries: Entry[] = [
    ...lists[kind].map(name => ({ key: key(name), name })),
    ...Object.entries(aliases[kind]).map(([alias, name]) => ({ key: key(alias), name })),
  ];
  return [kind, { entries, byKey: new Map(entries.map(entry => [entry.key, entry.name])) }];
})) as Record<MusicTermKind, { entries: Entry[]; byKey: Map<string, string> }>;

function editDistance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
}

/**
 * Turns what someone typed into a known term.
 * Returns { match } for a known term, { suggestion } for a likely typo, or {} when it isn't a music term.
 */
export function resolveMusicTerm(input: string, kind: MusicTermKind): { match?: string; suggestion?: string } {
  const typed = key(input);
  if (!typed) return {};
  const { entries, byKey } = indexes[kind];
  const exact = byKey.get(typed) ?? (typed.endsWith("s") ? byKey.get(typed.slice(0, -1)) : undefined);
  if (exact) return { match: exact };

  // Allow one typo in short words, two in longer ones.
  const allowance = typed.length <= 5 ? 1 : 2;
  let best: { name: string; distance: number } | undefined;
  for (const entry of entries) {
    if (Math.abs(entry.key.length - typed.length) > allowance) continue;
    const distance = editDistance(typed, entry.key);
    if (distance <= allowance && (!best || distance < best.distance)) best = { name: entry.name, distance };
  }
  return best ? { suggestion: best.name } : {};
}

/** True when the term is on our list (or is another way of writing something on it). */
export function isKnownMusicTerm(term: string, kind: MusicTermKind) {
  return Boolean(resolveMusicTerm(term, kind).match);
}

/** Known terms that start with (or contain) what's been typed so far, best matches first. */
export function suggestMusicTerms(input: string, kind: MusicTermKind, limit = 6): string[] {
  const typed = key(input);
  if (!typed) return [];
  const ranked = new Map<string, number>();
  for (const entry of indexes[kind].entries) {
    const rank = entry.key.startsWith(typed) ? 0 : entry.key.includes(typed) ? 1 : -1;
    if (rank < 0) continue;
    const current = ranked.get(entry.name);
    if (current === undefined || rank < current) ranked.set(entry.name, rank);
  }
  return [...ranked.entries()]
    .sort((a, b) => a[1] - b[1] || a[0].length - b[0].length)
    .slice(0, limit)
    .map(([name]) => name);
}
