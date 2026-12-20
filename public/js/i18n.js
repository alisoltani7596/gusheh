// Interface text in Persian and English. The choice is kept on this device.

const KEY = "gusheh:lang";
export const LANG = (() => { try { return localStorage.getItem(KEY) === "en" ? "en" : "fa"; } catch { return "fa"; } })();
export function setLang(l) { try { localStorage.setItem(KEY, l); } catch {} location.reload(); }

// Digits in the reader's script.
export const digits = (n) => (LANG === "fa" ? String(n).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]) : String(n));

const fa = {
  appName: "گوشه",
  colors: ["فیروزه‌ای", "زعفرانی", "اناری", "بنفش"],
  err: {
    bounds: "بیرون از صفحه",
    occupied: "این خانه‌ها پُر است",
    edge: "از پهلو به رنگ خودتان چسبیده",
    start: "باید خانهٔ گوشه را بپوشاند",
    corner: "باید از گوشه به رنگ خودتان بچسبد",
    used: "این قطعه استفاده شده",
    "not-your-turn": "نوبت شما نیست",
    stale: "صفحه به‌روز شد؛ دوباره بزنید",
    started: "بازی شروع شده و جا ندارد",
    full: "بازی پر است (۴ نفر)",
    name: "اسم را بنویسید",
    "need-players": "حداقل ۲ نفر لازم است",
    "host-only": "فقط سازندهٔ بازی",
    "no-room": "این بازی پیدا نشد",
    network: "اتصال برقرار نشد؛ دوباره امتحان کنید",
  },
  errGeneric: "خطا؛ دوباره امتحان کنید",
  colorOut: (c) => `رنگ ${c} دیگر جای خالی ندارد و کنار رفت`,
  titleTurn: "● نوبت شماست — گوشه",
  newGame: "بازی جدید",
  rules: "قوانین",
  gone: "پاک شده",
  finished: "تمام شد",
  notStarted: "شروع نشده",
  results: "نتیجه",
  resume: "ادامه",
  remove: "حذف",
  inProgress: "در جریان",
  finishedH: "تمام‌شده",
  removeConfirm: "از فهرست حذف شود؟",
  home: "صفحهٔ اول",
  levels: { easy: "آسان", medium: "متوسط", hard: "سخت" },
  nextBot: "ربات بعدی",
  hints: "نقطه‌های راهنما",
  on: "روشن",
  off: "خاموش",
  language: "زبان",
  you: "(شما)",
  yourName: "اسم شما",
  enter: "ورود",
  whoAreYou: "شما کدامید؟",
  watchOnly: "فقط تماشا",
  areYou: (n) => `شما ${n} هستید؟`,
  shareText: (link) => `بیا با هم «گوشه» بازی کنیم! روی این لینک بزن و اسمت را بنویس:\n${link}`,
  shareShort: "بیا با هم «گوشه» بازی کنیم!",
  whatsapp: "واتساپ",
  telegram: "تلگرام",
  copy: "کپی",
  share: "اشتراک",
  invite: "دعوت",
  mic: "میکروفون",
  players: "بازیکن‌ها",
  bot: "ربات",
  botName: (n) => `ربات ${digits(n)}`,
  start: "شروع",
  startNoBots: "شروع بدون ربات",
  waitingStart: (n) => `منتظر شروع توسط <b>${n}</b>`,
  leave: "خروج",
  leaveConfirm: "خروج از بازی؟",
  menu: "منو",
  board: "صفحهٔ بازی",
  confirm: "✓ تأیید",
  link: "لینک",
  gameLink: "لینک بازی",
  settings: "تنظیمات",
  micOff: "🔇 میکروفون خاموش شد",
  mutedTalk: "🔇 میکروفون شما خاموش است",
  micHelp: "میکروفون در دسترس نیست. اجازهٔ میکروفون را بدهید، یا بازی را در کروم/سافاری باز کنید (نه داخل واتساپ/تلگرام).",
  gameOver: "🏁 پایان بازی",
  overMsg: "پایان بازی",
  shared: "(مشترک)",
  yourTurn: "نوبت شما",
  turnOf: (n) => `نوبت ${n}`,
  offline: "آفلاین",
  micOn: "میکروفون روشن",
  watching: "تماشا",
  waitingFor: (n) => `منتظر ${n}…`,
  pickPiece: "یک قطعه انتخاب کنید",
  placeIt: "جایش را روی صفحه بزنید",
  rotateHint: "· چرخش: دوباره روی قطعه",
  noFit: "جا نمی‌شود؛ روی قطعه بزنید تا بچرخد",
  altHint: "حالت دیگر: دوباره همان‌جا",
  pieceLabel: (n) => `قطعهٔ ${digits(n)} خانه‌ای`,
  tapRotate: "، بزنید تا بچرخد",
  flip: "آینه",
  connected: "متصل",
  reconnecting: "قطع؛ وصل می‌شویم…",
  again: "یک دست دیگر",
  pickFirst: "اول یک قطعه انتخاب کنید",
  close: "بستن",
  zoomIn: "بزرگ‌نمایی",
  zoomOut: "کوچک‌نمایی",
  rulesHTML: (grid) => `<h2>قوانین</h2>
    <ul>
      <li>هر رنگ ۲۱ قطعه دارد؛ تا می‌توانید بیشتر بگذارید.</li>
      <li>قطعهٔ اول: خانهٔ گوشهٔ رنگ خودتان.</li>
      <li>بعد: <b>گوشه‌به‌گوشه</b> با رنگ خودتان، <b>نه پهلوبه‌پهلو</b>. کنار رنگ‌های دیگر آزاد است.</li>
    </ul>${grid}
    <ul>
      <li>امتیاز: هر خانهٔ باقی‌مانده ۱−؛ همهٔ قطعه‌ها ۱۵+؛ آخری تک‌خانه ۵+.</li>
      <li>۲ نفر: هر نفر دو رنگ. ۳ نفر: رنگ چهارم مشترک و بی‌امتیاز.</li>
    </ul>
    <h3>حرکت</h3>
    <ol>
      <li>قطعه را بزنید؛ دوباره بزنید تا بچرخد؛ ⇋ آینه.</li>
      <li>جایش را روی صفحه بزنید، بعد «✓ تأیید».</li>
      <li>صفحهٔ کوچک؟ دکمهٔ ＋ یا باز کردن دو انگشت روی صفحه.</li>
    </ol>`,
};

const en = {
  appName: "Gusheh",
  colors: ["Teal", "Saffron", "Pomegranate", "Purple"],
  err: {
    bounds: "Off the board",
    occupied: "Those squares are taken",
    edge: "Touches your color on a side",
    start: "Must cover your corner square",
    corner: "Must touch your color at a corner",
    used: "Piece already used",
    "not-your-turn": "Not your turn",
    stale: "Board updated; try again",
    started: "Game has started and is full",
    full: "Game is full (4 players)",
    name: "Enter your name",
    "need-players": "At least 2 players needed",
    "host-only": "Game creator only",
    "no-room": "Game not found",
    network: "No connection; try again",
  },
  errGeneric: "Error; try again",
  colorOut: (c) => `${c} has no moves left`,
  titleTurn: "● Your turn — Gusheh",
  newGame: "New game",
  rules: "Rules",
  gone: "Deleted",
  finished: "Finished",
  notStarted: "Not started",
  results: "Results",
  resume: "Resume",
  remove: "Remove",
  inProgress: "In progress",
  finishedH: "Finished",
  removeConfirm: "Remove from the list?",
  home: "Home",
  levels: { easy: "Easy", medium: "Medium", hard: "Hard" },
  nextBot: "Next bot",
  hints: "Hint dots",
  on: "On",
  off: "Off",
  language: "Language",
  you: "(you)",
  yourName: "Your name",
  enter: "Join",
  whoAreYou: "Which one are you?",
  watchOnly: "Just watch",
  areYou: (n) => `Are you ${n}?`,
  shareText: (link) => `Let's play Gusheh together! Tap the link and enter your name:\n${link}`,
  shareShort: "Let's play Gusheh together!",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  copy: "Copy",
  share: "Share",
  invite: "Invite",
  mic: "Microphone",
  players: "Players",
  bot: "Bot",
  botName: (n) => `Bot ${n}`,
  start: "Start",
  startNoBots: "Start without bots",
  waitingStart: (n) => `Waiting for <b>${n}</b> to start`,
  leave: "Leave",
  leaveConfirm: "Leave this game?",
  menu: "Menu",
  board: "Game board",
  confirm: "✓ Place",
  link: "Link",
  gameLink: "Game link",
  settings: "Settings",
  micOff: "🔇 Mic turned off",
  mutedTalk: "🔇 Your mic is off",
  micHelp: "Microphone not available. Allow microphone access, or open the game in Chrome/Safari (not inside WhatsApp/Telegram).",
  gameOver: "🏁 Game over",
  overMsg: "Game over",
  shared: "(shared)",
  yourTurn: "Your turn",
  turnOf: (n) => `${n}'s turn`,
  offline: "offline",
  micOn: "mic on",
  watching: "Watching",
  waitingFor: (n) => `Waiting for ${n}…`,
  pickPiece: "Pick a piece",
  placeIt: "Tap where it goes",
  rotateHint: "· tap the piece again to rotate",
  noFit: "Doesn't fit; tap the piece to rotate",
  altHint: "Tap again for another fit",
  pieceLabel: (n) => `${n}-square piece`,
  tapRotate: ", tap to rotate",
  flip: "Flip",
  connected: "Connected",
  reconnecting: "Offline; reconnecting…",
  again: "Play again",
  pickFirst: "Pick a piece first",
  close: "Close",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  rulesHTML: (grid) => `<h2>Rules</h2>
    <ul>
      <li>Each color has 21 pieces; place as many as you can.</li>
      <li>First piece: cover your color's corner square.</li>
      <li>After that: touch your own color <b>corner to corner</b>, <b>never side to side</b>. Touching other colors is fine.</li>
    </ul>${grid}
    <ul>
      <li>Score: −1 per square left in hand; +15 for placing all pieces; +5 more if the last one is the single square.</li>
      <li>2 players: two colors each. 3 players: the fourth color is shared and scores nothing.</li>
    </ul>
    <h3>How to move</h3>
    <ol>
      <li>Tap a piece; tap it again to rotate; ⇋ flips it.</li>
      <li>Tap where it goes on the board, then “✓ Place”.</li>
      <li>Small board? Use ＋ or spread two fingers on it.</li>
    </ol>`,
};

const DICT = { fa, en };
export const T = DICT[LANG];

// Flags drawn here so they look the same on every phone (Windows shows no flag emoji).
// Persian: the Lion and Sun flag (green, white, red with the golden lion and sun).
export const FLAG_FA = `<svg viewBox="0 0 42 24" aria-hidden="true" class="flag">
  <rect width="42" height="8" fill="#239f40"/><rect y="8" width="42" height="8" fill="#fff"/><rect y="16" width="42" height="8" fill="#da0000"/>
  <g fill="#e1a500" stroke="#e1a500">
    <circle cx="23.2" cy="9.6" r="2.3" stroke="none"/>
    <g stroke-width=".45" stroke-linecap="round">
      <path d="M23.2 6.4v-1M25.5 7.3l.7-.7M26.4 9.6h1M25.5 11.9l.7.7M20.9 7.3l-.7-.7M20 9.6h-1"/>
    </g>
  </g>
  <g fill="#b07a00" stroke="#b07a00" stroke-linejoin="round">
    <path stroke-width=".2" d="M16.6 12.2c.2-1 .9-1.6 1.8-1.5.6.1 1 .5 1.6.5h3.4c1 0 1.7.4 1.9 1.3l.2 2.6h-.7l-.4-1.8-.6 1.8h-.7l.2-1.9h-2.6l-.5 1.9h-.7l.1-1.8-.6 1.8h-.7l.4-2.3c-.6-.1-1-.3-1.1-.6z"/>
    <circle cx="17.6" cy="11.1" r="1.25" stroke="none"/>
    <path fill="none" stroke-width=".45" stroke-linecap="round" d="M25.4 12.1c.9-.3 1.2-1 .9-1.9"/>
    <path fill="none" stroke="#7a7a7a" stroke-width=".5" stroke-linecap="round" d="M16.4 12l-1.6-3.4"/>
  </g>
</svg>`;
// English: the United Kingdom flag.
export const FLAG_EN = `<svg viewBox="0 0 60 30" aria-hidden="true" class="flag">
  <clipPath id="ukc"><path d="M30 15h30v15zv15H0zH0V0zV0h30z"/></clipPath>
  <path d="M0 0v30h60V0z" fill="#012169"/>
  <path d="M0 0l60 30m0-30L0 30" stroke="#fff" stroke-width="6"/>
  <path d="M0 0l60 30m0-30L0 30" clip-path="url(#ukc)" stroke="#C8102E" stroke-width="4"/>
  <path d="M30 0v30M0 15h60" stroke="#fff" stroke-width="10"/>
  <path d="M30 0v30M0 15h60" stroke="#C8102E" stroke-width="6"/>
</svg>`;

// The language switch: two flag buttons.
export function langSwitchHTML() {
  return `<div class="langsw" role="group" aria-label="${T.language}">
    <button class="btn lang${LANG === "fa" ? " on" : ""}" data-lang="fa" lang="fa">${FLAG_FA}<span>فارسی</span></button>
    <button class="btn lang${LANG === "en" ? " on" : ""}" data-lang="en" lang="en">${FLAG_EN}<span>English</span></button>
  </div>`;
}
export function wireLangSwitch(root) {
  root.querySelectorAll("[data-lang]").forEach((b) => (b.onclick = () => { if (b.dataset.lang !== LANG) setLang(b.dataset.lang); }));
}
