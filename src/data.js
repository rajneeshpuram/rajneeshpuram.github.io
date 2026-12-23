/* =============================================================================
   STATIC CONSTANTS, ICONS, COVER THEMES, CURATED DISCOVERY & BILINGUAL SYNONYMS
   Read-only global constants consumed by core.js, player.js, and screens.js.
   ============================================================================= */

const DEFAULT_CATALOG_URL = 'https://github.com/rajneesh-live/words-by-rajneesh/raw/refs/heads/main/osho-corpus.ndjson.br';
const IS_FILE_BUILD = window.location.protocol === 'file:';
const SPEED_STEPS = [0.85, 1, 1.15, 1.25, 1.5, 1.75];
const SLEEP_OPTIONS = [
  { value: 'off', label: 'Off' },
  { value: '10', label: '10 minutes' },
  { value: '15', label: '15 minutes' },
  { value: '30', label: '30 minutes' },
  { value: '45', label: '45 minutes' },
  { value: '60', label: '60 minutes' },
];
const LARGE_COLLECTION_CONFIRM_THRESHOLD = 3000;
const DYNAMIC_PAGE_SIZE = 50;
const PREVIEW_PAGE_SIZE = 40;
const SEARCH_PAGE_SIZE = 30;
const MAX_AUDIO_MAP_CACHE = 80;
const MAX_TEXT_CACHE = 40;
const REFOCUS_IDLE_MS = 3000;
const RING_CIRCUMFERENCE = 2 * Math.PI * 15.5;

const DISCOVERY_SHELVES = {
  hooks: { title: 'Unconventional & Real World', sub: 'Taboo, politics & modern life' },
  people: { title: 'People, Places & History', sub: 'Mystics, rebels & civilizations' },
  inner: { title: 'Inner Alchemy', sub: 'Witnessing, mind & silence' },
};

const RAW_DISCOVERY_DATA = `
/* === PASTE_DISCOVERY_START === */
hooks|sex|sex|Osho on Sex|संभोग · कामवासना
hooks|death|death|Osho on Death|मृत्यु · Beyond Fear
hooks|aids|aids|Osho on AIDS|Fear & Modern Crisis
hooks|drugs|drug|Osho on Drugs & Alcohol|नशा · शराब · Escapism
hooks|brain|brain|Osho on the Brain|मस्तिष्क · Biocomputer
hooks|poverty|poverty|Osho on Poverty|Economics & Conditioning
hooks|war|war|Osho on War|युद्ध · Violence
hooks|communism|communism|Osho on Communism|State & Revolution
hooks|psychoanalysis|psychoanalysis|Osho on Psychoanalysis|Therapy & The Unconscious
hooks|revolution|revolution|Osho on Revolution|Rebellion vs. Politics
hooks|money|money|Osho on Money|धन · Materialism
hooks|politics|politics|Osho on Politics|राजनीति · Power Games
hooks|orgasm|orgasm|Osho on Orgasm|Energy & Peak Experience
hooks|government|government|Osho on Government|Authority & Control
hooks|loneliness|loneliness|Osho on Loneliness|Aloneness vs. Isolation
hooks|computer|computer|Osho on Computers|Technology & Mind
hooks|devil|devil|Osho on the Devil|Sin, Hell & Fear
hooks|homosexuality|homosexuality|Osho on Homosexuality|Taboo & Conditioning
hooks|electricity|विद्युत|Osho on Energy & Electricity|विद्युत · Inner Current
hooks|hypnosis|hypnosis|Osho on Hypnosis|Suggestion & Mind
hooks|nonviolence|अहिंसा|Osho on Nonviolence|अहिंसा · Truth vs. Ideal
hooks|boredom|boredom|Osho on Boredom|Restlessness & Stillness
hooks|technology|technology|Osho on Technology|Machines & Future
hooks|superstition|अंधविश्वास|Osho on Superstition|अंधविश्वास · Blind Belief
hooks|nuclear|nuclear|Osho on Nuclear War|Weapons & Extinction
hooks|celibacy|ब्रह्मचर्य|Osho on Celibacy|ब्रह्मचर्य · Repression
hooks|food|food|Osho on Food & Body|Diet & Sensitivity
hooks|suicide|suicide|Osho on Suicide|आत्महत्या · Life & Crisis
hooks|guilt|guilt|Osho on Guilt|Conscience & Shame
hooks|culture|संस्कृति|Osho on Culture|संस्कृति · Society
hooks|repression|दमन|Osho on Repression|दमन · Psychology
hooks|marriage|marriage|Osho on Marriage|विवाह · Freedom
hooks|abortion|abortion|Osho on Abortion|Morality & Choice
hooks|parents|parents|Osho on Parents|Family & Conditioning
hooks|commune|commune|Osho on Communes|Living Together
hooks|science|science|Osho on Science|विज्ञान · Objective Inquiry
hooks|church|church|Osho on the Church|Institutions & Dogma
hooks|capitalism|capitalism|Osho on Capitalism|Wealth & Ambition
hooks|ghosts|ghost|Osho on Ghosts|भूत · Fear & Illusion
hooks|astrology|astrology|Osho on Astrology|ज्योतिष · Fate & Stars
hooks|education|school|Osho on School & Education|Conditioning the Child
hooks|socialism|socialism|Osho on Socialism|Equality & Power
hooks|priests|priest|Osho on Priests|Organized Religion
hooks|superman|superman|Osho on the Superman|Nietzsche & Evolution
people|buddha|buddha|Osho on Buddha|बुद्ध · Awakening
people|zen|zen|Osho on Zen|झेन · Present Moment
people|jesus|jesus|Osho on Jesus|जीसस · ईसा
people|bodhidharma|bodhidharma|Osho on Bodhidharma|बोधिधर्म · Fierce Zen
people|nanak|नानक|Osho on Guru Nanak|नानक · Ek Omkar
people|gandhi|gandhi|Osho on Gandhi|गांधी · Critique & Politics
people|india|india|Osho on India|भारत · Culture & Paradox
people|kabir|kabir|Osho on Kabir|कबीर · Rebel Mystic
people|vivekananda|विवेकानंद|Osho on Vivekananda|विवेकानंद · East & West
people|zorba|zorba|Zorba the Buddha|Earth & Sky
people|gurdjieff|gurdjieff|Osho on Gurdjieff|गुरजिएफ · Fourth Way
people|rabia|राबिया|Osho on Rabia|राबिया · Sufi Mystic
people|krishnamurti|krishnamurti|Osho on Krishnamurti|कृष्णमूर्ति · Pathless Land
people|rinzai|rinzai|Osho on Rinzai|Zen Master
people|tao|tao|Osho on Tao|ताओ · Flow of Nature
people|mahavira|mahavira|Osho on Mahavira|महावीर · Austerity
people|charvaka|चार्वाक|Osho on Charvaka|चार्वाक · Indian Materialism
people|ramakrishna|ramakrishna|Osho on Ramakrishna|रामकृष्ण · Devotion
people|hindu|hindu|Osho on Hinduism|हिंदू · Tradition
people|diogenes|diogenes|Osho on Diogenes|डायोजनीज · Radical Freedom
people|soviet-union|soviet union|Osho on Soviet Russia|रूस · Communism
people|heraclitus|heraclitus|Osho on Heraclitus|The Hidden Harmony
people|zarathustra|zarathustra|Osho on Zarathustra|जरथुस्त्र · Laughter & Fire
people|jain|jain|Osho on Jainism|जैन · Mahavira
people|mansoor|मंसूर|Osho on Mansoor|मंसूर · Anal Haq
people|chuang-tzu|chuang tzu|Osho on Chuang Tzu|The Empty Boat
people|sufi|sufi|Osho on Sufism|सूफी · Mystics of Love
people|christianity|christianity|Osho on Christianity|ईसाई · Church vs. Christ
people|krishna|krishna|Osho on Krishna|कृष्ण · Playfulness
people|morarji-desai|morarji desai|Osho on Morarji Desai|Indian Politics
people|america|america|Osho on America|अमेरिका · West & Wealth
people|stalin|stalin|Osho on Stalin|स्टैलिन · Totalitarianism
people|socrates|socrates|Osho on Socrates|सुकरात · Inquiry
people|tantra|tantra|Osho on Tantra|तंत्र · Transformation
people|picasso|picasso|Osho on Picasso|पिकासो · Modern Art
people|china|china|Osho on China|चीन · Tao & History
people|nietzsche|nietzsche|Osho on Nietzsche|नीत्शे · Zarathustra
people|lao-tzu|lao tzu|Osho on Lao Tzu|लाओत्से · Tao Te Ching
people|aristotle|aristotle|Osho on Aristotle|अरस्तू · Logic
people|ghalib|गालिब|Osho on Ghalib|गालिब · Poetry
people|japan|japan|Osho on Japan|जापान · Zen & Discipline
people|nasruddin|nasruddin|Mulla Nasruddin Stories|मुल्ला नसरुद्दीन · Wit
people|freud|freud|Osho on Sigmund Freud|फ्रायड · Psychology
people|shankara|shankara|Osho on Adi Shankara|शंकराचार्य · Advaita
people|shiva|shiva|Osho on Shiva|शिव · Vigyan Bhairav
people|israel|israel|Osho on Israel & Jews|History & Suffering
people|sanskrit|sanskrit|Osho on Sanskrit|संस्कृत · Language
people|tibet|tibet|Osho on Tibet|तिब्बत · Tantra & Mysticism
people|marx|marx|Osho on Karl Marx|मार्क्स · Materialism
people|varanasi|varanasi|Osho on Varanasi|Kashi & Tradition
people|germany|germany|Osho on Germany|जर्मनी · History & Mind
people|jung|jung|Osho on Carl Jung|जुंग · Unconscious
people|kashmir|kashmir|Osho on Kashmir|कश्मीर · Shaivism & Beauty
people|lenin|lenin|Osho on Lenin|लेनिन · Revolution
people|meera|meera|Osho on Meera|मीरा · Ecstatic Devotion
people|milarepa|milarepa|Osho on Milarepa|Tibetan Mystic
people|oregon|oregon|Osho on Oregon|Rajneeshpuram
people|khajuraho|खजुराहो|Osho on Khajuraho|खजुराहो · Tantra & Art
people|plato|plato|Osho on Plato|प्लेटो · Philosophy
people|galileo|galileo|Osho on Galileo|Science vs. Church
people|hitler|hitler|Osho on Hitler|हिटलर · Power & Madness
people|patanjali|patanjali|Osho on Patanjali|पतंजलि · Yoga Sutras
people|rumi|रूमी|Osho on Rumi|रूमी · Sufi Poetry
people|einstein|einstein|Osho on Einstein|आइंस्टीन · Science & Mystery
people|ashtavakra|अष्टावक्र|Osho on Ashtavakra|अष्टावक्र · Radical Advaita
inner|ego|ego|Osho on Ego|अहंकार · Dropping Mind
inner|freedom|freedom|Osho on Freedom|स्वतंत्रता · Responsibility
inner|dreams|dream|Osho on Dreams|स्वप्न · Subconscious
inner|witness|witness|Osho on Witnessing|साक्षी · Pure Observation
inner|fear|fear|Osho on Fear|भय · Facing the Unknown
inner|doubt|doubt|Osho on Doubt|संदेह · संशय · Inquiry
inner|surrender|surrender|Osho on Surrender|समर्पण · Letting Go
inner|silence|silence|Osho on Silence|मौन · Inner Stillness
inner|poetry|poetry|Osho on Poetry|कविता · Heart
inner|intellect|intellect|Osho on Intellect|Logic vs. Wisdom
inner|hypocrisy|चरित्र|Osho on Character|चरित्र · Mask vs. Real
inner|concentration|concentration|Osho on Concentration|एकाग्रता vs. Meditation
inner|greed|greed|Osho on Greed|लोभ · Endless Desire
inner|aloneness|aloneness|Osho on Aloneness|एकाकी · Freedom
inner|karma|karma|Osho on Karma|कर्म · Cause & Effect
inner|detachment|वैराग्य|Osho on Detachment|वैराग्य · Inner Space
inner|laughter|laughter|Osho on Laughter|हंसी · Cosmic Joke
inner|creativity|creativity|Osho on Creativity|Rebellion & Art
inner|devotion|भक्ति|Osho on Devotion|भक्ति · Path of Heart
inner|samadhi|samadhi|Osho on Samadhi|समाधि · Peak Awareness
inner|emptiness|emptiness|Osho on Emptiness|शून्य · Nothingness
inner|suffering|suffering|Osho on Suffering|पीड़ा · Awakening
inner|craving|तृष्णा|Osho on Craving|तृष्णा · Desire
inner|anger|anger|Osho on Anger|क्रोध · Energy & Fire
inner|longing|विरह|Osho on Longing|विरह · Spiritual Thirst
inner|music|music|Osho on Music|संगीत · Harmony
inner|rebel|rebel|Osho on Rebellion|Individuality
inner|intuition|intuition|Osho on Intuition|Beyond Intellect
inner|nirvana|nirvana|Osho on Nirvana|निर्वाण · Beyond Mind
inner|attachment|आसक्ति|Osho on Attachment|आसक्ति · Clinging
inner|suchness|तथाता|Osho on Suchness|तथाता · Accepting What Is
inner|meditation|meditation|Osho on Meditation|ध्यान · Witnessing
inner|love|love|Osho on Love|प्रेम · Compassion
/* === PASTE_DISCOVERY_END === */
`;

const CURATED_COLLECTIONS = RAW_DISCOVERY_DATA.split('\n')
  .map(line => line.trim())
  .filter(line => line && !line.startsWith('/*') && !line.startsWith('*') && !line.startsWith('//'))
  .map(line => {
    const [shelf, id, query, title, sub, lang = 'both'] = line.split('|').map(part => part.trim());
    return { shelf, id, query, title, sub, lang };
  })
  .filter(item => ['hooks', 'people', 'inner'].includes(item.shelf) && item.id && item.query && item.title && item.sub);

const ABOUT_FAQS = [
  {
    q: 'How does offline listening work?',
    a: 'The complete transcript catalog and bilingual search index are stored on your device during first setup, so browsing and search always work offline. Audio streams paragraph-by-paragraph on demand and caches automatically as you listen, or you can tap the download icon on any collection to save all of its audio offline.',
  },
  {
    q: 'Do I need an account or login?',
    a: 'No. Everything—your Liked passages, Topic Collections, listening history, and cached audio—lives privately inside your browser on this device. There is no server account or tracking. You can export and restore a JSON backup anytime under Manage Data.',
  },
  {
    q: 'What is included in the catalog?',
    a: 'Thousands of Osho’s Hindi and English discourse series, paired with paragraph-level transcripts and precise audio timestamp alignments. You can browse original discourse series in Explore or create Topic Collections from any search.',
  },
  {
    q: 'How does bilingual search work?',
    a: 'Search runs locally across both Hindi (Devanagari) and English transcripts at once. Related concepts are linked across languages—for example, searching “meditation” also matches “ध्यान”, and “Buddha” matches “बुद्ध”—with light typo tolerance.',
  },
  {
    q: 'Why do some paragraphs not play audio?',
    a: 'A small number of discourses or individual passages in the archive do not have aligned audio timestamps. During playback, the player automatically skips text-only paragraphs and continues smoothly with the next playable passage.',
  },
  {
    q: 'How do direct links work?',
    a: 'You can copy a direct link to any Series, Discourse, Curated Collection, or specific paragraph using Copy link. Opening a paragraph link takes the listener straight to that discourse and highlights that exact passage.',
  },
  {
    q: 'Will clearing browser data erase my progress?',
    a: 'Yes. Because all data is stored locally in IndexedDB, clearing site data in your browser settings removes your downloaded catalog, cached audio, and history. Export a backup in Manage Data whenever you want to keep a safe copy.',
  },
];

const ICONS = {
  play: `<svg class="ic fill" viewBox="0 0 24 24"><path d="M7.5 4.8v14.4c0 .8.85 1.3 1.55.9l11.2-7.2a1.05 1.05 0 0 0 0-1.8L9.05 3.9C8.35 3.5 7.5 4 7.5 4.8Z"/></svg>`,
  pause: `<svg class="ic fill" viewBox="0 0 24 24"><rect x="6" y="4.5" width="4.2" height="15" rx="1.2"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2"/></svg>`,
  back: `<svg class="ic" viewBox="0 0 24 24"><path d="M19 12H5M11.5 18.5 5 12l6.5-6.5"/></svg>`,
  search: `<svg class="ic sm" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7.5"/><path d="m21 21-4.35-4.35"/></svg>`,
  close: `<svg class="ic xs" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
  heart: `<svg class="ic sm" viewBox="0 0 24 24"><path d="M19.5 13.5 12 20.5l-7.5-7a5.2 5.2 0 0 1 7.5-7.2 5.2 5.2 0 0 1 7.5 7.2Z"/></svg>`,
  heartFill: `<svg class="ic fill" viewBox="0 0 24 24"><path d="M19.5 13.5 12 20.5l-7.5-7a5.2 5.2 0 0 1 7.5-7.2 5.2 5.2 0 0 1 7.5 7.2Z"/></svg>`,
  more: `<svg class="ic sm" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/></svg>`,
  download: `<svg class="ic sm" viewBox="0 0 24 24" style="stroke-width:2.1"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>`,
  badgeOffline: `<svg class="badge-ic" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M8 .5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15ZM6.875 3.6a1.125 1.125 0 0 1 2.25 0v5l1.28-1.4a1.125 1.125 0 0 1 1.59 1.59l-3.2 3.2a1.125 1.125 0 0 1-1.59 0l-3.2-3.2a1.125 1.125 0 0 1 1.59-1.59l1.28 1.4Z"/></svg>`,
  badgeListened: `<svg class="badge-ic" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M8 .5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15ZM3.7 9.1a1.125 1.125 0 0 1 1.6-1.6l1.55 1.55 4.02-4.3a1.125 1.125 0 0 1 1.65 1.53l-4.8 5.2a1.125 1.125 0 0 1-1.62.02Z"/></svg>`,
  exportFile: `<svg class="ic sm" viewBox="0 0 24 24"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>`,
  link: `<svg class="ic sm" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
  check: `<svg class="ic xs" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>`,
  checkLg: `<svg class="ic" viewBox="0 0 24 24" style="stroke-width:2.4"><path d="M20 6 9 17l-5-5"/></svg>`,
  listenedCheck: `<svg class="ic sm" viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg>`,
  trash: `<svg class="ic sm" viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>`,
  plus: `<svg class="ic sm" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>`,
  pin: `<svg class="ic sm" viewBox="0 0 24 24"><path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`,
  pinFill: `<svg class="ic xs fill" viewBox="0 0 24 24"><path d="M16 3l5 5-2 2-2.5-1L13 12.5V16l-2 2-3.5-3.5L4 18l-1-1 3.5-3.5L3 10l2-2h3.5L12 4.5 11 2l2-2 3 3Z"/></svg>`,
  arrowLeft: `<svg class="ic xs" viewBox="0 0 24 24"><path d="M19 12H5M11 5l-7 7 7 7"/></svg>`,
  arrowRight: `<svg class="ic xs" viewBox="0 0 24 24"><path d="M5 12h14M13 5l7 7-7 7"/></svg>`,
  arrowUp: `<svg class="ic xs" viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg>`,
  arrowDown: `<svg class="ic xs" viewBox="0 0 24 24"><path d="M12 5v14M19 12l-7 7-7-7"/></svg>`,
  copy: `<svg class="ic sm" viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  external: `<svg class="ic sm" viewBox="0 0 24 24"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`,
  upload: `<svg class="ic sm" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>`,
  speed: `<svg class="ic sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  moon: `<svg class="ic sm" viewBox="0 0 24 24"><path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11Z"/></svg>`,
  reset: `<svg class="ic sm" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5"/></svg>`,
  chevronRight: `<svg class="ic sm" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>`,
  settings: `<svg class="ic sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 .92-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51.92H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`,
  install: `<svg class="ic sm" viewBox="0 0 24 24"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01M12 7v6m0 0-2.5-2.5M12 13l2.5-2.5"/></svg>`,
  backup: `<svg class="ic sm" viewBox="0 0 24 24"><path d="M12 2v10m0 0-3-3m3 3 3-3M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/></svg>`,
  database: `<svg class="ic sm" viewBox="0 0 24 24"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3"/></svg>`,
  info: `<svg class="ic sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>`,
  user: `<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>`,
};

const COVER_THEMES = [
  { c1: '#148a5b', c2: '#0b4730', cover: 'linear-gradient(145deg, #17a36b 0%, #0b4730 100%)', mini: '#125338', sticky: '#10442f', sheet: 'linear-gradient(180deg, #166544 0%, #0d3223 52%, #0b120f 100%)', hero: 'linear-gradient(180deg, rgba(23, 163, 107, 0.56) 0%, rgba(18, 18, 18, 0.96) 86%, #121212 100%)' },
  { c1: '#2e6de0', c2: '#153273', cover: 'linear-gradient(145deg, #2e6de0 0%, #153273 100%)', mini: '#1d448f', sticky: '#183673', sheet: 'linear-gradient(180deg, #2452ab 0%, #132854 52%, #0c1018 100%)', hero: 'linear-gradient(180deg, rgba(46, 109, 224, 0.58) 0%, rgba(18, 18, 18, 0.96) 86%, #121212 100%)' },
  { c1: '#d9532f', c2: '#732312', cover: 'linear-gradient(145deg, #e05c38 0%, #732312 100%)', mini: '#8c311b', sticky: '#6d2616', sheet: 'linear-gradient(180deg, #a63b21 0%, #4d1b10 52%, #150e0c 100%)', hero: 'linear-gradient(180deg, rgba(224, 92, 56, 0.54) 0%, rgba(18, 18, 18, 0.96) 86%, #121212 100%)' },
  { c1: '#7c42d9', c2: '#391a70', cover: 'linear-gradient(145deg, #7c42d9 0%, #391a70 100%)', mini: '#4f2891', sticky: '#3e2073', sheet: 'linear-gradient(180deg, #5f31ad 0%, #2c1752 52%, #120e1a 100%)', hero: 'linear-gradient(180deg, rgba(124, 66, 217, 0.56) 0%, rgba(18, 18, 18, 0.96) 86%, #121212 100%)' },
  { c1: '#c72c64', c2: '#631331', cover: 'linear-gradient(145deg, #d6336c 0%, #631331 100%)', mini: '#801c41', sticky: '#631633', sheet: 'linear-gradient(180deg, #99224e 0%, #471126 52%, #160c10 100%)', hero: 'linear-gradient(180deg, rgba(214, 51, 108, 0.54) 0%, rgba(18, 18, 18, 0.96) 86%, #121212 100%)' },
  { c1: '#1497ab', c2: '#094957', cover: 'linear-gradient(145deg, #16a3b8 0%, #094957 100%)', mini: '#0f6070', sticky: '#0d4c59', sheet: 'linear-gradient(180deg, #127485 0%, #0b3942 52%, #0b1214 100%)', hero: 'linear-gradient(180deg, rgba(22, 163, 184, 0.56) 0%, rgba(18, 18, 18, 0.96) 86%, #121212 100%)' },
  { c1: '#c98a14', c2: '#664308', cover: 'linear-gradient(145deg, #d99518 0%, #664308 100%)', mini: '#82570d', sticky: '#66440b', sheet: 'linear-gradient(180deg, #9c6811 0%, #473009 52%, #14110b 100%)', hero: 'linear-gradient(180deg, rgba(217, 149, 24, 0.52) 0%, rgba(18, 18, 18, 0.96) 86%, #121212 100%)' },
  { c1: '#495ce0', c2: '#202b7a', cover: 'linear-gradient(145deg, #4f63eb 0%, #202b7a 100%)', mini: '#2e3c9c', sticky: '#25307c', sheet: 'linear-gradient(180deg, #3a4ab8 0%, #1a2259 52%, #0e101a 100%)', hero: 'linear-gradient(180deg, rgba(79, 99, 235, 0.56) 0%, rgba(18, 18, 18, 0.96) 86%, #121212 100%)' },
];

const ART_PATTERNS = [
  'radial-gradient(circle at 92% 8%, rgba(255,255,255,0.20) 0 18%, transparent 18.4% 33%, rgba(255,255,255,0.13) 33.4% 46%, transparent 46.4% 62%, rgba(255,255,255,0.08) 62.4% 74%, transparent 74.4%)',
  'radial-gradient(circle at 82% 20%, rgba(255,255,255,0.22) 0 28%, transparent 28.5%), radial-gradient(circle at 14% 78%, rgba(255,255,255,0.12) 0 34%, transparent 34.5%)',
  'radial-gradient(ellipse 125% 74% at 50% -12%, rgba(255,255,255,0.20) 0 64%, transparent 64.6%), radial-gradient(circle at 88% 84%, rgba(255,255,255,0.10) 0 26%, transparent 26.5%)',
  'linear-gradient(126deg, rgba(255,255,255,0.17) 0 38%, transparent 38.4% 58%, rgba(0,0,0,0.16) 58.4% 100%), radial-gradient(circle at 86% 18%, rgba(255,255,255,0.18) 0 22%, transparent 22.6%)',
  'radial-gradient(circle at 100% 0%, rgba(255,255,255,0.20) 0 32%, rgba(255,255,255,0.10) 32.4% 58%, transparent 58.6%), linear-gradient(180deg, transparent 55%, rgba(0,0,0,0.14) 100%)',
  'conic-gradient(from 205deg at 78% 24%, rgba(255,255,255,0.22) 0deg 85deg, rgba(255,255,255,0.06) 85deg 190deg, rgba(0,0,0,0.14) 190deg 285deg, rgba(255,255,255,0.16) 285deg 360deg)',
];

const RAW_SYNONYMS = `
/* === PASTE_SYNONYMS_START === */
बुद्ध, गौतम बुद्ध, तथागत, buddha, buddhas, buddhahood
कबीर, kabir
कृष्ण, श्रीकृष्ण, krishna
महावीर, वर्धमान, mahavir, mahavira
नानक, गुरुनानक, nanak
मीरा, मीराबाई, meera, mira
गोरख, गोरखनाथ, gorakh, gorakhnath
पतंजलि, patanjali
लाओत्से, लाओत्सु, lao tzu, laotzu
जीसस, क्राइस्ट, ईसा, jesus, christ
सुकरात, socrates
अरस्तू, aristotle
प्लेटो, plato
जरथुस्त्र, zarathustra
उपनिषद, उपनिषद्, upanishad, upanishads
गीता, भगवद्गीता, gita, bhagavad gita
वेद, veda, vedas
कुरान, koran, quran
बाइबिल, bible
ध्यान, ध्यानी, meditation, meditate
प्रेम, प्यार, मोहब्बत, love
विवाह, शादी, marriage, married
मौन, चुप्पी, निःशब्द, silence, silent
संन्यास, सन्न्यास, संन्यासी, sannyas, sannyasin
समाधि, samadhi
झेन, जेन, zen
सूफी, sufi, sufism
ताओ, tao, taoist
तंत्र, तांत्रिक, tantra
योग, योगी, yoga
मृत्यु, मौत, death, dying
अहंकार, अहम, ego
साक्षी, साक्षीभाव, witness, witnessing
करुणा, compassion
चेतना, होश, जागरूकता, consciousness, awareness
भय, डर, fear
क्रोध, गुस्सा, anger
आनंद, उत्सव, bliss, celebration
प्रार्थना, prayer
मन, mind
परमात्मा, ईश्वर, भगवान, god, divine, existence
भारत, india, indian
जैन, jain, jainas
हिंदू, hindu, hinduism
बौद्ध, buddhism, buddhist
ईसाई, christian, christianity
मुसलमान, इस्लाम, mohammedan, islam
मोहम्मद, mohammed
अल्लाह, allah
शिव, shiva
अर्जुन, arjuna
बोधिधर्म, bodhidharma
गांधी, gandhi
हिटलर, hitler, adolf hitler
लेनिन, lenin
स्टैलिन, stalin
मार्क्स, marx, karl marx
फ्रायड, freud, sigmund freud
जुंग, jung
नीत्शे, nietzsche
आइंस्टीन, einstein, albert einstein
डार्विन, darwin
पिकासो, picasso
डायोजनीज, diogenes
कृष्णमूर्ति, krishnamurti
गुरजिएफ, gurdjieff
विवेकानंद, vivekananda
रामकृष्ण, ramakrishna
शंकराचार्य, shankara, shankaracharya
नागार्जुन, nagarjuna
नसरुद्दीन, मुल्ला, nasruddin, mulla nasruddin
अकबर, akbar
रवींद्रनाथ, rabindranath
इंदिरा, indira
जवाहरलाल, jawaharlal
जापान, japan
जर्मनी, germany, german
तिब्बत, tibet
चीन, china, chinese
रूस, russia, soviet union, soviet
अमेरिका, अमरीका, america, american
इंग्लैंड, england, british
कश्मीर, kashmir
पाकिस्तान, pakistan
यूनान, greece, greek, athens
संस्कृत, sanskrit
सेक्स, संभोग, कामवासना, यौन, sex, sexual
आत्महत्या, suicide
राजनीति, politics, politician, politicians
धन, पैसा, money, wealth
युद्ध, war
शराब, नशा, drug, drugs, alcohol
अंधविश्वास, superstition
ब्रह्मचर्य, celibacy
हिंसा, violence
अहिंसा, nonviolence
भूत, प्रेत, ghost, ghosts
ज्योतिष, astrology
विज्ञान, science
मस्तिष्क, brain
सपना, स्वप्न, dream, dreams
दमन, repression, suppression
संदेह, संशय, doubt
लोभ, greed
घृणा, hate
पीड़ा, दुख, suffering, pain
स्वतंत्रता, freedom
समर्पण, surrender
एकाग्रता, concentration
निर्वाण, nirvana
शून्य, शून्यता, emptiness, nothingness
भक्ति, devotion
श्रद्धा, विश्वास, faith, trust, belief
वैराग्य, detachment
तृष्णा, वासना, desire
आलस्य, laziness, boredom
समाज, society
संस्कृति, culture
संगीत, music
कविता, poetry
नृत्य, dance
हंसी, laughter
परिवार, family, parents
/* === PASTE_SYNONYMS_END === */
`;

const SYNONYM_GROUPS = RAW_SYNONYMS.split('\n')
  .map(line => line.trim())
  .filter(line => line && !line.startsWith('/*') && !line.startsWith('*') && !line.startsWith('//'))
  .map(line => line.split(',').map(term => term.trim().toLowerCase()).filter(Boolean))
  .filter(group => group.length);

const SYNONYM_MAP = new Map();
for (const grp of SYNONYM_GROUPS) {
  const low = grp.map(w => w.toLowerCase());
  for (const w of low) SYNONYM_MAP.set(w, low);
}