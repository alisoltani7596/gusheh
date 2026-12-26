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
  sounds: "صدا", on: "روشن", off: "خاموش",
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
  micBusy: "برنامهٔ دیگری از میکروفون استفاده می‌کند. آن را ببندید و دوباره بزنید.",
  micNone: "میکروفونی پیدا نشد.",
  micLost: "🔇 میکروفون قطع شد؛ دوباره بزنید",
  noLink: "🎤 ارتباط صوتی برقرار نمی‌شود؛ هنوز تلاش می‌کنیم. وی‌پی‌ان را روشن یا خاموش کنید.",
  voiceFull: "گفتگوی صوتی پر است",
  voiceElsewhere: "گفتگوی صوتی در صفحهٔ دیگری باز شد",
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
  rotate: "چرخش",
  move: { up: "بالا", down: "پایین", left: "چپ", right: "راست" },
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
      <li>جایش را روی صفحه بزنید؛ با فلش‌ها جابه‌جا کنید. زیر صفحه: چرخش، ⇋ آینه، ✕ برداشتن، ✓ تأیید.</li>
      <li>صفحهٔ کوچک؟ دکمهٔ ذره‌بین یا باز کردن دو انگشت روی صفحه.</li>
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
  sounds: "Sound", on: "on", off: "off",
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
  micBusy: "Another app is using the microphone. Close it and tap again.",
  micNone: "No microphone found.",
  micLost: "🔇 Mic was cut off; tap to turn it on again",
  noLink: "🎤 Voice can't connect yet; still trying. Try turning your VPN on or off.",
  voiceFull: "Voice chat is full",
  voiceElsewhere: "Voice chat opened in another tab",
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
  rotate: "Rotate",
  move: { up: "Move up", down: "Move down", left: "Move left", right: "Move right" },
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
      <li>Tap where it goes; nudge it with the arrows. Below the board: rotate, ⇋ flip, ✕ take back, ✓ place.</li>
      <li>Small board? Tap the magnifier or spread two fingers on it.</li>
    </ol>`,
};

const DICT = { fa, en };
export const T = DICT[LANG];

// Flags drawn here so they look the same on every phone (Windows shows no flag emoji).
// Persian: the Lion and Sun flag.
export const FLAG_FA = `<img src="img/flag-fa.png" alt="" aria-hidden="true" class="flag" width="26" height="15">`;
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
