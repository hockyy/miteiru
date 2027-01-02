import {cantonesePhrases} from "../dictionary/learnerPhrases";
import {cantoneseHints} from "../dictionary/studyPacks";
import {asUsual} from "./cantoneseSpelling";
import {cantoneseReach} from "./cantoneseReach";

// Some short words change sense or tone with a neighbour. Keep the words
// separately selectable, and send only a bounded sense key to the gloss cache.
const variants = {
  low: {word: "低", hint: "low"},
  meeting: {word: "會", hint: "meeting"},
  club: {word: "會", hint: "association"},
  knowPerson: {word: "識", hint: "know"},
  clutchRound: {word: "殘局", hint: "clutch round"},
  chessEndgame: {word: "殘局", hint: "endgame"},
  aftermath: {word: "殘局", hint: "aftermath"},
  returnToTaiwan: {word: "返台", hint: "back to Taiwan"},
  hitANerve: {word: "破防", hint: "hit a nerve"},
  takePart: {word: "落場", hint: "join in"},
  accuseUnfairly: {word: "屈人", hint: "blame unfairly"},
  extort: {word: "屈人", hint: "extort"},
  scoredKills: {word: "殺到", hint: "got kills", reading: "saat3 dou2"},
  hasFlavour: {word: "有味", hint: "flavourful"},
  smells: {word: "有味", hint: "smells"},
  displayScreen: {word: "芒", hint: "screen", reading: "mon1"},
  grainAwn: {word: "芒", hint: "awn", reading: "mong4"},
  foam: {word: "起泡", hint: "form bubbles", reading: "hei2 pou5"},
  steep: {word: "泡", hint: "steep", reading: "paau3"},
  bubble: {word: "泡", hint: "bubble", reading: "pou5"},
  blister: {word: "起泡", hint: "blister", reading: "hei2 pok1"},
  watchClosely: {word: "mon", hint: "monitor"},
  socialLike: {word: "like", hint: "like", reading: "lai1"},
  screenGrab: {word: "圖", hint: "image"},
  turnOnCam: {word: "開", hint: "turn on"},
  required: {word: "要", hint: "have to"},
  caughtOn: {word: "勾", hint: "snag"},
  swimRing: {word: "水泡", hint: "swim ring", reading: "seoi2 pou5"},
  skinBlister: {word: "水泡", hint: "blister", reading: "seoi2 pok1"},
  itching: {word: "痕", hint: "itchy", reading: "han4"},
  scratchMark: {word: "痕", hint: "mark", reading: "han2"},
  urgeToTalk: {word: "口痕", hint: "can't shut up"},
  urgeToEat: {word: "口痕", hint: "peckish"},
  mahjong: {word: "麻雀", hint: "mahjong", reading: "maa4 zoek2"},
  sparrow: {word: "麻雀", hint: "sparrow", reading: "maa4 zoek3"},
  allowed: {word: "準", hint: "allow"},
  lostWay: {word: "迷", hint: "lose"},
  minute: {word: "分", hint: "minute"},
  paparazzi: {word: "狗仔", hint: "paparazzi"},
  puppy: {word: "狗仔", hint: "puppy"},
  shortOf: {word: "差", hint: "short", reading: "caa1"},
  shortBy: {word: "爭", hint: "short", reading: "zaang1"},
  almost: {word: "爭", hint: "nearly", reading: "zaang1"},
  owe: {word: "爭", hint: "owe", reading: "zaang1"},
  competeFor: {word: "爭", hint: "vie for", reading: "zaang1"},
  workShift: {word: "返", hint: "work", reading: "faan1"},
  flightTransfer: {word: "轉機", hint: "change planes", reading: "zyun3 gei1"},
  betterTurn: {word: "轉機", hint: "turnaround", reading: "zyun2 gei1"},
  turnHead: {word: "轉頭", hint: "turn head"},
  tripCount: {word: "轉", hint: "trip", reading: "zyun3"},
  switchTo: {word: "轉", hint: "switch", reading: "zyun3"},
  typedZo: {word: "左", hint: "done", reading: "zo2"},
  goalie: {word: "龍門", hint: "goalkeeper"},
  typeSuffix: {word: "型", hint: "type"},
  measure: {word: "度", hint: "measure", reading: "dok6"},
  measuring: {word: "量", hint: "measure", reading: "loeng4"},
  weigh: {word: "磅", hint: "weigh"},
  amount: {word: "量", hint: "amount", reading: "loeng6"},
  degrees: {word: "度", hint: "degrees", reading: "dou6"},
  degreeUnit: {word: "度", hint: "degree", reading: "dou6"},
  rise: {word: "升", hint: "rise"},
  doorCount: {word: "度", hint: "counter", reading: "dou6"},
  powerUnit: {word: "度", hint: "kWh", reading: "dou6"},
  angle: {word: "角", hint: "angle"},
  pen: {word: "筆", hint: "pen"},
  brushStroke: {word: "筆", hint: "stroke"},
  sum: {word: "筆", hint: "sum"},
  spouse: {word: "先生", hint: "husband"},
  plum: {word: "李", hint: "plum", reading: "lei2"},
  underground: {word: "地下", hint: "underground", reading: "dei6 haa6"},
  groundFloor: {word: "地下", hint: "ground floor", reading: "dei6 haa2"},
  forcefully: {word: "大力", hint: "with force"},
  this:      {word: "呢", hint: "this", reading: "nei1"},
  topic:     {word: "呢", hint: "as for…"},
  praise:    {word: "正", hint: "awesome", reading: "zeng3"},
  ongoing:   {word: "正", hint: "now"},
  very:      {word: "好", hint: "very"},
  should:    {word: "要", hint: "should"},
  objection: {word: "喎", hint: "though"},
  let:       {word: "等", hint: "let"},
  allow:     {word: "畀", hint: "let"},
  tell:      {word: "話", hint: "tell", reading: "waa6"},
  said:      {word: "話", hint: "say", reading: "waa6"},
  recipient: {word: "畀", hint: "to"},
  recipientAlt: {word: "俾", hint: "to"},
  identify:  {word: "嚟", hint: "is"},
  manner:    {word: "得", hint: "links"},
  onlyHave:  {word: "得", hint: "only"},
  gotPoints: {word: "得", hint: "get"},
  emphatic:  {word: "並", hint: "at all"},
  didNot:    {word: "冇", hint: "didn't"},
  allowAlt:  {word: "俾", hint: "let"},
  passive:   {word: "畀", hint: "passive"},
  passiveAlt:{word: "俾", hint: "passive"},
  video:     {word: "片", hint: "video", reading: "pin2"},
  serviceSite:{word: "平台", hint: "platform"},
  terrace:   {word: "平台", hint: "terrace"},
  highlights:{word: "精華", hint: "highlights"},
  channel:   {word: "台", hint: "channel"},
  channelAlt:{word: "臺", hint: "channel"},
  unmute:    {word: "開聲", hint: "sound on"},
  streaming: {word: "開", hint: "start"},
  active:    {word: "中", hint: "ongoing", reading: "zung1"},
  follow:    {word: "追", hint: "follow"},
  remind:    {word: "提", hint: "remind"},
  housing:   {word: "單位", hint: "flat"},
  matchCounter: {word: "場", hint: "counter", reading: "coeng4"},
  bill:      {word: "單", hint: "bill"},
  segment:   {word: "段", hint: "counter"},
  need:      {word: "使", hint: "need", reading: "sai2"},
  briefly:   {word: "下", hint: "a bit", reading: "haa5"},
  brieflyHa: {word: "吓", hint: "a bit", reading: "haa5"},
  during:    {word: "下", hint: "while", reading: "haa5"},
  duringHa:  {word: "吓", hint: "while", reading: "haa5"},
  habitual:  {word: "開", hint: "usually", reading: "hoi1"},
  stroll:    {word: "散", hint: "stroll", reading: "saan3"},
  divorce:   {word: "離", hint: "divorce", reading: "lei4"},
  onlyWho:   {word: "先", hint: "alone"},
  next:      {word: "下", hint: "next", reading: "haa6"},
  previous:  {word: "上", hint: "last", reading: "soeng6"},
  current:   {word: "今", hint: "this"},
  bunch:     {word: "梳", hint: "bunch"},
  hideAway:  {word: "匿", hint: "hide", reading: "nei1"},
  taunt:     {word: "寸", hint: "taunt"},
  snarky:    {word: "寸", hint: "snarky"},
  tasteFood: {word: "入口", hint: "in the mouth"},
  importGoods: {word: "入口", hint: "import"},
  exportGoods: {word: "出口", hint: "export"},
  speakOut:  {word: "出口", hint: "say it"},
  thrilling: {word: "刺激", hint: "exciting"},
  irritant:  {word: "刺激", hint: "irritate"},
  takeOver:  {word: "接住", hint: "take over"},
  suddenlyRemember: {word: "醒起", hint: "remember"},
  failed:    {word: "炒粉", hint: "flop"},
  friedNoodles: {word: "炒粉", hint: "fried noodles"},
  rawVideo:  {word: "生肉", hint: "untranslated"},
  subbedVideo: {word: "熟肉", hint: "subbed video"},
  batch:     {word: "底", hint: "counter"},
  roundItem: {word: "粒", hint: "counter"},
  lid:       {word: "蓋", hint: "lid", reading: "goi3"},
  cover:     {word: "蓋", hint: "cover", reading: "koi3"},
  forSure:   {word: "實", hint: "surely"},
  thisTime:  {word: "鑊", hint: "time"},
  typedManually: {word: "手打", hint: "typed by hand"},
  typeText: {word: "打", hint: "type"},
  phoneCall: {word: "打", hint: "call"},
  quickInput: {word: "速成", hint: "Quick input"},
  cangjieInput: {word: "倉頡", hint: "Cangjie input"},
  accelerated: {word: "速成", hint: "accelerated"},
  filmCounter: {word: "出", hint: "counter"},
  inVain: {word: "白", hint: "in vain"},
  takeDig: {word: "抽水", hint: "take a dig"},
  cashIn: {word: "抽水", hint: "cash in"},
  pumpWater: {word: "抽水", hint: "pump water"},
  waterPump: {word: "泵", hint: "pump"},
  frame: {word: "屈", hint: "blame"},
  pressure: {word: "屈", hint: "coerce"},
  model: {word: "款", hint: "style"},
  pinched: {word: "夾", hint: "pinch"},
  matched: {word: "夾", hint: "get on"},
  pickFood: {word: "夾", hint: "take"},
  getThrough: {word: "通", hint: "through"},
  figureOut: {word: "通", hint: "get it"},
  level: {word: "呢", hint: "level", reading: "le1"},
  gameFinish: {word: "爆", hint: "finish"},
  beatGame: {word: "打爆", hint: "beat the game"},
  videoGame: {word: "機", hint: "game"},
  gamepad: {word: "手掣", hint: "controller"},
  handbrake: {word: "手掣", hint: "handbrake"},
  reviewClip: {word: "回帶", hint: "go back"},
  inflate: {word: "打氣", hint: "pump up"},
  result:    {word: "到", hint: "manage", reading: "dou2"},
  touch:     {word: "掂", hint: "touch", reading: "dim3"},
  capable:   {word: "掂", hint: "sorted", reading: "dim6"},
  foodOrder: {word: "叫", hint: "order"},
  foodOrderAlt: {word: "嗌", hint: "order"},
  named:     {word: "叫", hint: "called"},
  request:   {word: "叫", hint: "ask to"},
  countUp:   {word: "數", hint: "count", reading: "sou2"},
  figure:    {word: "數", hint: "figure", reading: "sou3"},
  moneyDue:  {word: "數", hint: "amount", reading: "sou3"},
  ready:     {word: "定", hint: "ahead"},
  steady:    {word: "定", hint: "still"},
  until:     {word: "到", hint: "until", reading: "dou3"},
  extent:    {word: "到", hint: "so…that", reading: "dou3"},
  manage:    {word: "做到", hint: "manage to do", reading: "zou6 dou2"},
  workTo:    {word: "做到", hint: "work until", reading: "zou6 dou3"},
  workSo:    {word: "做到", hint: "work so…", reading: "zou6 dou3"},
  metropolis:{word: "都會", hint: "metropolis", reading: "dou1 wui6"},
  finish:    {word: "埋", hint: "finish"},
  alongside: {word: "埋", hint: "too"},
  closer:    {word: "埋", hint: "closer"},
  bury:      {word: "埋", hint: "bury"},
  tapCard:   {word: "嘟", hint: "tap (a card)"},
  pair:      {word: "對", hint: "pair"},
  allergyTo: {word: "對", hint: "to"},
  toward:    {word: "對", hint: "toward"},
  versus:    {word: "對", hint: "vs."},
  scoreRatio:{word: "比", hint: "to", reading: "bei2"},
  decide:    {word: "定", hint: "decide"},
  endUp:     {word: "成", hint: "become", reading: "sing4"},
  fixture:   {word: "場", hint: "match", reading: "coeng4"},
  prize:     {word: "大獎", hint: "grand prize"},
  straight:  {word: "直落", hint: "in a row"},
  ranking:   {word: "名", hint: "place", reading: "ming4"},
  people:    {word: "名", hint: "counter", reading: "ming4"},
  teenagers: {word: "十零", hint: "teenage", reading: "sap6 leng1"},
  earlyTwenties: {word: "廿零", hint: "early 20s", reading: "jaa6 leng1"},
  drawLots:  {word: "抽", hint: "draw", reading: "cau1"},
  cluster:   {word: "抽", hint: "bunch", reading: "cau1"},
  checkMatch:{word: "對", hint: "check"},
  drama:     {word: "花生", hint: "drama"},
  spectate:  {word: "睇戲", hint: "watch drama"},
  score:     {word: "分", hint: "points"},
  divide:    {word: "分", hint: "divide"},
  tellApart: {word: "分", hint: "tell"},
  degree:    {word: "分", hint: "degree"},
  fraction:  {word: "分", hint: "parts"},
  fractionOf:{word: "之", hint: "of"},
  deduct:    {word: "扣", hint: "deduct"},
  examItem:  {word: "題", hint: "problem"},
  primaryTwo:{word: "小二", hint: "Primary 2", reading: "siu2 ji6"},
  primaryThree:{word: "小三", hint: "Primary 3", reading: "siu2 saam1"},
  promote:   {word: "升", hint: "move up"},
  inGrade:   {word: "讀", hint: "study"},
  wear:      {word: "着", hint: "wear", reading: "zoek3"},
  wearAlt:   {word: "著", hint: "wear", reading: "zoek3"},
  asleep:    {word: "着", hint: "asleep", reading: "zoek6"},
  asleepAlt: {word: "著", hint: "asleep", reading: "zoek6"},
  sleep:     {word: "覺", hint: "sleep", reading: "gaau3"},
  ignite:    {word: "着", hint: "light", reading: "zoek6"},
  igniteAlt: {word: "著", hint: "light", reading: "zoek6"},
  raw:       {word: "生", hint: "raw"},
  birth:     {word: "生", hint: "have", reading: "saang1"},
  askGaa:    {word: "㗎", hint: "asks"},
  hold:      {word: "住", hint: "keep"},
  yet:       {word: "住", hint: "yet"},
  object:    {word: "將", hint: "object"},
  mic:       {word: "咪", hint: "mic", reading: "mai1"},
  forbid:    {word: "咪", hint: "don't", reading: "mai5"},
  obvious:   {word: "咪", hint: "then", reading: "mai6"},
  doneYet:   {word: "未", hint: "yet?"},
  more:      {word: "啲", hint: "more"},
  some:      {word: "有啲", hint: "some"},
  really:    {word: "咩", hint: "really?"},
  possess:   {word: "嘅", hint: "’s"},
  relative:  {word: "嘅", hint: "that"},
  modifier:  {word: "嘅", hint: "links"},
  assert:    {word: "嘅", hint: "indeed"},
  money:     {word: "蚊", hint: "dollar"},
  insect:    {word: "蚊", hint: "insect"},
  before:    {word: "過", hint: "before"},
  again:     {word: "過", hint: "again"},
  than:      {word: "過", hint: "than"},
  cross:     {word: "過", hint: "cross"},
  worth:     {word: "過", hint: "worth"},
  hey:       {word: "喂", hint: "hey!", reading: "wai3"},
  agree:     {word: "好", hint: "okay"},
  thanks:    {word: "晒", hint: "a lot"},
  letGo:     {word: "算", hint: "let go"},
  then:      {word: "啦", hint: "then"},
  notice:    {word: "喎", hint: "oh!", reading: "wo3"},
  exclaim:   {word: "啊", hint: "ah!", reading: "aa1"},
  puzzled:   {word: "啊", hint: "huh?", reading: "aa2"},
  surprise:  {word: "啊", hint: "ah"},
  emphasis:  {word: "啊", hint: "stress"},
  suggest:   {word: "啦", hint: "let’s"},
  urge:      {word: "啦", hint: "urging"},
  change:    {word: "啦", hint: "now"},
  question:  {word: "呢", hint: "and…?"},
  wonder:    {word: "呢", hint: "wonder"},
  armour:    {word: "甲", hint: "armour"},
  break:     {word: "爆", hint: "break"},
  ten:       {word: "拾", hint: "ten"},
  time:      {word: "點", hint: "o’clock"},
  place:     {word: "度", hint: "place"},
  hit:       {word: "中", hint: "hit", reading: "zung3"},
  right:     {word: "中", hint: "right", reading: "zung3"},
  ticket:    {word: "飛", hint: "ticket"},
  letter:    {word: "信", hint: "letter"},
  envelope:  {word: "封", hint: "counter"},
  drive:     {word: "車", hint: "drive"},
  park:      {word: "泊", hint: "park", reading: "paak3"},
  photo:     {word: "相", hint: "photo", reading: "soeng2"},
  seat:      {word: "位", hint: "spot", reading: "wai2"},
  guests:    {word: "位", hint: "counter", reading: "wai2"},
  room:      {word: "房", hint: "room", reading: "fong2"},
  whole:     {word: "成", hint: "whole", reading: "seng4"},
  askHow:    {word: "點知", hint: "how know?"},
  surpriseBut:{word: "點知", hint: "but then"},
  hours:     {word: "個鐘", hint: "hours"},
  about:     {word: "約", hint: "about"},
  round:     {word: "局", hint: "round", reading: "guk6"},
  takePhoto: {word: "影", hint: "shoot"},
  ride:      {word: "搭", hint: "ride", reading: "daap3"},
  clockHand: {word: "搭", hint: "×5 min", reading: "daap6"},
  flight:    {word: "機", hint: "flight"},
  inTime:    {word: "切", hint: "in time"},
  game:      {word: "鋪", hint: "round", reading: "pou1"},
  gameAlt:   {word: "舖", hint: "round", reading: "pou1"},
  language:  {word: "咩話", hint: "what language?"},
  voice:     {word: "聲", hint: "voice", reading: "seng1"},
  sound:     {word: "聲", hint: "sound", reading: "seng1"},
  goBack:    {word: "返", hint: "return", reading: "faan1"},
  resume:    {word: "返", hint: "again", reading: "faan1"},
  board:     {word: "上", hint: "get on", reading: "soeng5"},
  getOff:    {word: "落", hint: "get off"},
  goUp:      {word: "上", hint: "go up", reading: "soeng5"},
  attend:    {word: "上", hint: "attend", reading: "soeng5"},
  online:    {word: "上", hint: "access", reading: "soeng5"},
  classifier:{word: "道", hint: "counter"},
  onlyThen:  {word: "先", hint: "then"},
  likeThis:  {word: "咁", hint: "thus", reading: "gam2"},
  vehicle:   {word: "架", hint: "counter", reading: "gaa3"},
  service:   {word: "班", hint: "service"},
  device:    {word: "部", hint: "counter"},
  machine:   {word: "機", hint: "device"},
  portion:   {word: "份", hint: "counter", reading: "fan6"},
  sport:     {word: "打", hint: "play"},
  bodilyAction: {word: "打", hint: "give…"},
  ask:       {word: "唔該", hint: "please"},
  daughter:  {word: "女", hint: "daughter", reading: "neoi2"},
  female:    {word: "女", hint: "female", reading: "neoi5"},
  son:       {word: "仔", hint: "son", reading: "zai2"},
  tickle:    {word: "唧", hint: "tickle", reading: "zit1"},
  squeeze:   {word: "唧", hint: "squeeze", reading: "zit1"},
  size:      {word: "碼", hint: "size"},
  sitting:   {word: "頓", hint: "counter"},
  later:     {word: "一陣", hint: "in a bit"},
  burst:     {word: "一陣", hint: "a burst of"},
  extra:     {word: "多", hint: "more"},
  moreThousands: {word: "千幾", hint: "×1,000 + more"},
  moreHundreds: {word: "百幾", hint: "×100 + more"},
  moreTenThousands: {word: "萬幾", hint: "×10,000 + more"},
  odd:       {word: "幾", hint: "-odd"},
  several:   {word: "幾", hint: "several"},
  quite:     {word: "幾", hint: "quite"},
  either:    {word: "唔", hint: "or not?"},
  free:      {word: "得", hint: "free?"},
  holiday:   {word: "假", hint: "leave", reading: "gaa3"},
  falsehood: {word: "假", hint: "fake", reading: "gaa2"},
  timeOff:   {word: "放", hint: "take"},
  requestLeave: {word: "請", hint: "ask for"},
  receive:   {word: "收到", hint: "receive"},
  earn:      {word: "搵", hint: "earn"},
  recall:    {word: "記", hint: "recall"},
  jot:       {word: "記", hint: "note"},
  omit:      {word: "漏", hint: "miss"},
  repeated:  {word: "極", hint: "so much"},
  still:     {word: "都", hint: "still"},
  noShow:    {word: "放飛機", hint: "stand someone up"},
  ditch:     {word: "放", hint: "stand…"},
  ditched:   {word: "飛機", hint: "…up (no-show)"},
  quickWit:  {word: "轉數快", hint: "quick-witted"},
  instantKO: {word: "秒", hint: "fast KO"},
  bargain:   {word: "抵", hint: "bargain"},
  deserve:   {word: "抵", hint: "deserve"},
  withstand: {word: "抵", hint: "resist"},
  setCounter:{word: "副", hint: "counter"},
  rate:      {word: "率", hint: "rate", reading: "leot2"},
  lead:      {word: "率", hint: "lead", reading: "seot1"},
  chat:      {word: "偈", hint: "chat", reading: "gai2"},
  motor:     {word: "偈", hint: "engine", reading: "gai2"},
  barUnit:   {word: "格", hint: "segment"},
  health:    {word: "血", hint: "HP"},
  statPoint: {word: "點", hint: "point"},
  onePoint:  {word: "一點", hint: "one point"},
  gear:      {word: "裝", hint: "gear"},
  ninety:    {word: "九成", hint: "90%"},
  contain:   {word: "裝", hint: "hold"},
  feign:     {word: "裝", hint: "pretend"},
  warm:      {word: "溫", hint: "warm"},
  revise:    {word: "溫", hint: "review"},
  scene:     {word: "幕", hint: "scene"},
  pickUp:    {word: "執", hint: "pick up"},
  tidy:      {word: "執", hint: "tidy"},
  plant:     {word: "種", hint: "grow", reading: "zung3"},
  kind:      {word: "種", hint: "kind", reading: "zung2"},
  greens:    {word: "菜", hint: "greens"},
  course:    {word: "菜", hint: "dish"},
  cuisine:   {word: "菜", hint: "cuisine"},
  rideOn:    {word: "坐", hint: "ride", reading: "co5"},
  playMusic: {word: "彈", hint: "play", reading: "taan4"},
  ammo:      {word: "彈", hint: "ammo", reading: "daan2"},
  bounce:    {word: "彈", hint: "bounce", reading: "daan6"},
  kickedOut: {word: "彈", hint: "ejected", reading: "daan6"},
  crowded:   {word: "迫", hint: "packed"},
  crowdedAlt:{word: "逼", hint: "packed"},
  force:     {word: "迫", hint: "force"},
  forceAlt:  {word: "逼", hint: "force"},
  supporter: {word: "粉絲", hint: "fan", reading: "fen1 si2"},
  noodles:   {word: "粉絲", hint: "glass noodles", reading: "fan2 si1"},
  fruitPit:  {word: "核", hint: "pit", reading: "wat6"},
  powerBank: {word: "尿袋", hint: "power bank"},
  drainage:  {word: "尿袋", hint: "drainage bag"},
  storey:    {word: "樓", hint: "floor", reading: "lau2"},
  dwelling:  {word: "樓", hint: "flat", reading: "lau2"},
  block:     {word: "樓", hint: "block", reading: "lau2"},
  buildings: {word: "棟", hint: "counter"},
  largeStructures: {word: "座", hint: "counter", reading: "zo6"},
  vacant:    {word: "吉", hint: "empty"},
  mixing:    {word: "撈", hint: "mix", reading: "lou1"},
  earnLiving:{word: "撈", hint: "work", reading: "lou1"},
  scoopOut:  {word: "撈", hint: "scoop", reading: "laau4"},
  storefront:{word: "鋪", hint: "shop", reading: "pou3"},
  spread:    {word: "鋪", hint: "spread", reading: "pou1"},
  afford:    {word: "起", hint: "afford", reading: "hei2"},
  oddity:    {word: "怪", hint: "strange"},
  blame:     {word: "怪", hint: "blame"},
  monster:   {word: "怪", hint: "monster"},
  sniff:     {word: "聞", hint: "smell"},
  adjust:    {word: "校", hint: "adjust", reading: "gaau3"},
  school:    {word: "校", hint: "school", reading: "haau6"},
  adjustAlt: {word: "較", hint: "adjust", reading: "gaau3"},
  whiff:     {word: "朕", hint: "whiff", reading: "zam6"},
  whiffAlt:  {word: "浸", hint: "whiff", reading: "zam6"},
  soak:      {word: "浸", hint: "soak", reading: "zam3"},
  scent:     {word: "味", hint: "smell", reading: "mei6"},
  taste:     {word: "味", hint: "flavour", reading: "mei6"},
  dishes:    {word: "味", hint: "dish", reading: "mei6"},
  charge:    {word: "叉", hint: "charge"},
  fork:      {word: "叉", hint: "fork"},
  closeTo:   {word: "親", hint: "close"},
  eachTime:  {word: "親", hint: "each"},
  injury:    {word: "親", hint: "hurt"},
  fanWork:   {word: "同人", hint: "fan-made"},
  painting:  {word: "畫", hint: "picture", reading: "waa2"},
  draw:      {word: "畫", hint: "draw", reading: "waak6"},
  gun:       {word: "槍", hint: "gun"},
  shot:      {word: "槍", hint: "shot"},
  remit:     {word: "過", hint: "send"},
  refund:    {word: "退", hint: "refund"},
  returnItem:{word: "退", hint: "return"},
  back:      {word: "返", hint: "back", reading: "faan1"},
  retreat:   {word: "退", hint: "back up"},
  coax:      {word: "氹", hint: "coax", reading: "tam3"},
  pool:      {word: "氹", hint: "pool", reading: "tam5"},
  comfort:   {word: "呵", hint: "soothe"},
  match:     {word: "一場", hint: "one game"},
  downpour:  {word: "一場", hint: "a spell of"},
  showing:   {word: "一場", hint: "one show"},
  quality:   {word: "好嘢", hint: "good stuff"},
  watchable: {word: "好睇", hint: "worth watching"},
  shrimp:    {word: "蝦", hint: "shrimp"},
  bully:     {word: "蝦", hint: "bully"},
  scam:      {word: "呃", hint: "trick", reading: "ngaak1"},
  fired:     {word: "炒", hint: "fire"},
  letPeople: {word: "畀人", hint: "let others"},
  letOthers: {word: "俾人", hint: "let others"},
  questionZek:{word: "唧", hint: "really?", reading: "zek1"},
  skilled:   {word: "神", hint: "amazing"},
  early:     {word: "神", hint: "early"},
  alike:     {word: "似樣", hint: "look alike", reading: "ci5 joeng2"}
};

type Variant = keyof typeof variants | `echo:${string}` | "surname" | "title";

// In 重唔重要 the first syllable echoes 重要 (zung6), not 重 "heavy"
// (cung5). Only use exact boundaries reviewed in the current spoken pack.
function questionEcho(first: string, full: string) {
  if (first.length !== 1 || full.length < 2 || !full.startsWith(first)) return;
  const phrase = cantonesePhrases.get(first + "唔" + full);
  const parts = phrase?.parts;
  if (parts?.length === 3 && parts[0] === first && parts[1] === "唔" && parts[2] === full) return phrase;
}
const final = (next: string) => !next || /^[\p{P}\s]/u.test(next);
const levelEnd = (next: string) => final(next) || /^(?:喇|啦|未|囉|呀|咗|㗎|嘅|就|先|之後|嗰陣|喎|咁|添|再|會|要)/.test(next);
const pronouns = new Set(["我", "我哋", "你", "你哋", "佢", "佢哋", "大家"]);
const numeral = /^[零〇一二兩三四五六七八九十廿卅百千萬億壹貳參肆伍陸柒捌玖佰仟\d０-９]+$/;
const gradable = new Set([
  "chur", "hea", "down", "尖", "痕",
  "過分", "過份", "寸", "眼瞓", "神奇", "滿意", "幸福", "可憐", "邪惡", "清晰", "模糊", "詳細", "溫暖", "刺激",
  "早", "遲", "高", "低", "高分", "低分", "大聲", "細聲", "溫柔", "可愛", "客氣", "有心", "乖",
  "迫", "逼", "抵", "抵買", "抵食", "親", "專業", "嚴重", "威", "辣", "怪",
  "唔同", "得閒", "憎", "舒服", "奇怪", "複雜", "緊要", "驚訝", "無聊",
  "正", "正呀", "勁", "叻", "靚", "開心", "攰", "鍾意", "想", "快", "慢", "大", "細", "難", "易",
  "好笑", "好玩", "好睇", "好聽", "好食", "緊張", "得意", "似樣", "搞笑", "犀利", "驚", "嬲", "貴", "平", "遠",
  "近", "唔開心", "特別", "有趣", "明顯", "重要", "簡單", "容易", "慘", "癲", "嘈", "忙", "辛苦"
]);
const tentative = new Set([
  "匿", "check", "mon", "hea", "call",
  "睇", "試", "聽", "聞", "諗", "講", "傾", "問", "幫", "望", "查", "搵", "睇睇", "玩", "食", "飲", "休息", "磅",
  "唞", "笑", "練", "數", "解釋", "示範", "介紹", "展示", "做", "按", "等", "諗諗", "檢查", "分享",
  "估", "試試", "感受", "開", "留意", "撳", "討論", "研究", "比較", "考慮", "想像", "想問",
  "坐", "行", "散", "抹", "教", "避", "執", "抖", "吹", "摸", "了解", "確認", "放鬆", "測試", "觀察", "享受", "體驗"
]);
// With 得 or 唔 these verbs take a potential complement (食唔到).
// Without it, 到 may still introduce a time or destination (食到六點).
const potentialVerbs = new Set([
  "攞", "搵", "聽", "睇", "諗", "估", "贏", "做", "入", "見", "講", "買", "拎", "執", "記", "追", "接", "學", "識", "抽", "玩", "過", "影",
  "登入", "登出", "註冊", "下載", "上載", "安裝", "叉", "充", "返", "去", "嚟", "行", "走", "上", "落", "坐", "企", "瞓", "開", "閂", "帶", "打",
  "食", "飲", "答", "讀", "寫", "傳", "用", "換", "整", "裝", "揀", "約", "訂", "借", "收", "寄",
  "等", "趕", "捉", "掂", "避", "出", "揸", "畫", "嚇", "射", "兜", "車", "幫", "請", "救", "搶", "唱", "跑", "抬", "彈", "執"
]);

export const modifiesThing = (previous: string, part?: string) =>
  pronouns.has(previous) || part === "v" || part === "n" || part === "a" || gradable.has(previous)
  || /^(咗|緊|過|要|知|講|做|買|想|睇到|聽到|搵到|好|真|新|自己|噉|咁|其他|所有|一樣|同樣)$/.test(previous);

const experience = new Set(["睇", "聽", "講", "見", "試", "做", "玩", "諗", "食", "飲", "去", "用", "買", "試玩", "學", "讀", "問", "睇到"]);
const compare = new Set(["快", "慢", "大", "細", "靚", "高", "矮", "長", "短", "強", "勁", "貴", "平", "重", "輕", "多", "少", "好", "差"]);
const transport = /^(車|的士|巴士|小巴|單車|電單車|地鐵|飛機|火車|貨車|私家車|船|電車)$/;
const devices = /^(機|電話|手機|電腦|相機|冷氣機|電視|打印機|影印機|遊戲機|洗衣機|洗碗機|雪櫃|𨋢|車)$/;
const clothing = /^(?:衫|衫褲|襯衫|恤衫|外套|褸|西裝|校服|裙|褲|牛仔褲|鞋|波鞋|襪|制服|睡衣|拖鞋|件|對|套|條|咩|乜|厚|薄|多件|暖)/;
const untilTime = /^(?:聽日|聽朝|而家|今日|今晚|琴日|天光|天黑|半夜|夜晚|凌晨|朝早|深夜|尋日|晏晝|下晝|中午|黃昏|星期|幾點|幾時|幾耐|咁夜|最後)/;

const clockTime = (next: string, after: string) => (numeral.test(next) || next === "幾") && /^點/.test(after);
const periodWord = /^(?:(?:星期|禮拜)[一二三四五六日幾]?|月|年度|季度|學期|學年|周|週|賽季)$/;
const person = (word: string) => pronouns.has(word) || /^(?:人哋|人|阿媽|阿爸|爸爸|媽媽|阿哥|家姐|阿姐|阿妹|細佬|老師|老闆|同事|同學|警察|朋友|屋企人|對手)$/.test(word);
const requestAction = /^(?:去|嚟|返|食飯|幫|買|等|攞|拎|記住|唔好|小心|起身|快啲|行|坐|收聲|開|閂|睇|上嚟|落嚟|過嚟|埋單|送貨|收錢|做嘢|打電話)/;

const countsSeconds = (s: string) => numeral.test(s) || /^(?:半|幾|多|每|數|嗰|呢)$/.test(s);
const fanCreation = /^(?:誌|文|圖|畫|本|創作|小說|活動|作品|漫畫|遊戲|展|圈|歌|社團|作者|界)/;

// In chat the homophone 左 sometimes stands for the aspect marker 咗.
// Restrict this to clear changes of job, service or channel.
const changedItem = (next: string, after: string) => {
  const item = /^(?:咩|新|個|部|張|另一個|邊個|第二個)$/.test(next) ? after : next;
  return /^(?:工|台|臺|校|行業|公司|學校|手機|電話|電話號碼|電話卡|門號|地址|頭像|帳號|網名|密碼|用戶名|頭像相)$/.test(item);
};

// 睇到 the screen means "can see" (dou2). 睇到三點 is 睇 + 到
// "watch until" (dou3). Check both native words and proposed joins.
export function separateCantoneseCompound(word: string, prev = "", next = "", after = "") {
  // Keep the place name intact in 返台灣 and 返台北.
  if (word === "返台" && /^(?:灣|北|中|南|東|山)$/.test(next)) return true;
  // 睇好邊隊 asks who has the better chances. In 睇好啲 the
  // instruction is to look more carefully. Don't take 好 out of 好戲.
  if (word === "睇好" && (/^(?:啲|戲|耐|多|少|似|靚|清楚|睇|唔好|[件個啲]?(?:行李|手袋|銀包|細路|小朋友))/.test(next + after)
      || /^(?:幫手|幫我|記得|唔該|要)$/.test(prev) && /^(?:件|個|啲|佢|小朋友|細路|行李)/.test(next))) return true;
  // 點 may start the next question. 白讀 is a colloquial reading,
  // while 白讀咗咁多年書 describes wasted effort.
  if (word === "笑點" && /^(?:解|算|得|樣|知|會|做好)/.test(next + after)) return true;
  if (word === "白讀" && /^(?:咗|晒|完|咁多年|幾年)/.test(next + after)) return true;
  // 出 also stands for the classifier 齣 in an informal 呢出戲.
  if (word === "出戲" && /^(?:呢|嗰|邊|每|[一兩三四五六七八九十幾\d]+)$/.test(prev)) return true;
  if (word === "手指" && /^(?:住|向住|向佢|向我|向你|向人)/.test(next + after)) return true;
  // Leave the result complement in 諗唔通 and the repeated adjective
  // in 多唔多 intact. The same spellings start questions like 唔通你…？
  if (word === "唔通" && (final(next) && !!prev && !final(prev)
      || /^(?:諗|想|講|打|行|溝|接|駁|過|條路|路|喉|水管|言語|電話|水渠|渠|鼻|都|仲|又)$/.test(prev)
      || /^(?:過|知|氣|宵|風|順|告|用)/.test(next))) return true;
  if (word === "唔多" && (/^(?:多|差|點解|做咩|不如)$/.test(prev) || /^(?:啲|過|謝|餘|少)/.test(next))) return true;
  if (word === "唔抵" && (prev === "抵" || /^(?:得|抗|擋|食|買|玩|用|住)/.test(next))) return true;
  if (word === "唔抵得" && /^(?:住|順)/.test(next)) return true;
  if (word === "冇得" && (prev === "有" || /^(?:揀|分|罪|閒|益|失|獎)/.test(next))) return true;
  if (word === "係咪先" && !final(next) && !/^(?:呀|吖|啊|啦|呢|喎|啫)$/.test(next)) return true;
  if (word === "升呢" && !levelEnd(next)) return true;
  if (word === "冇計" && /^(?:錯|過|埋|漏|清楚|好|到|晒|入|時|數|分|錢|劃)/.test(next)) return true;
  if (word === "換電" && /^(?:池|芯|腦|話|視|器|線|掣|源|郵)/.test(next)) return true;
  // 去飲 is commonly a wedding banquet. Keep a following drink or
  // container with the ordinary verb 飲, including 去飲杯嘢.
  if (word === "去飲" || word === "飲杯") {
    const drink = /^(?:(?:返|多)?(?:一|兩|三|幾)?(?:啖|杯|樽|罐|碗|支|啲)?[凍熱暖冰]?)?(?:水|茶|酒|豆漿|汽水|飲品|咖啡|啤酒|檸|可樂|奶|湯|果汁|橙汁|涼茶|嘢)/;
    if (drink.test(next + after)) return true;
  }
  // Leave the ginkgo nut selectable in orders and recipes.
  if (word === "食白果" && (/^(?:腐竹|糖水|薏米|粥|湯|雞|豬肚|甜品|燉|會唔會)/.test(next + after)
      || /^(?:鍾意|中意|想|試|試吓|可以|一齊|唔好|唔敢|忌|淨係|成日|少|多|煮)$/.test(prev))) return true;
  if (/^[十廿百千]零$/.test(word) && /^[一二三四五六七八九十\d]/.test(next)) return true;
  if (word === "開張" && /^(?:單|收據|支票|發票|相|相片|圖|地圖|枱|凳|紙|表格|對賽表)$/.test(next)) return true;
  // In 一直落雨 the boundary is 一直 / 落雨.
  if (word === "直落" && (prev === "一" || /^(?:雨|雪|去|嚟|樓|山|車|地下|地下室)/.test(next))) return true;
  if (word === "大獎" && /^(?:金|勵|狀|牌)/.test(next)) return true;
  // 上場贏咗 refers to the previous match (soeng6). Keep the verb
  // 上場 (soeng5, take the field) in e.g. 換人上場 and the noun 下場
  // (fate or ending) when there is no clear match or screening cue.
  if (word === "上場" || word === "下場") {
    if (/^(?:換人|派|派佢|叫佢|準備|安排|後備|落場)$/.test(prev)) return false;
    if (/^(?:比賽|比數|球賽|賽事|(?:半|準|總)?決賽|對邊|邊個對|邊隊對|係邊個|係邊隊|幾點|幾時開|踢成|輸咗|贏咗|打成|對手|先發球|開波|開場|電影)/.test(next + after)) return true;
  }
  // 個水煲 is the kettle. 啲水煲滾未 and 用水煲湯 use 煲 as a verb.
  if (word === "水煲" && /^(?:啲|啖|杯|樽|壺|用|加|煲|熱|暖|凍|清|滾)$/.test(prev)
      && /^(?:滾|好|咗|緊|乾|過|湯|粥|茶|幾耐|未)/.test(next)) return true;
  if (/^(?:熱|凍|暖)水$/.test(word) && /^(?:餃|果|平|泥|彩|質|準|庫|晶)/.test(next)) return true;
  if (word === "手痕" && /^(?:隻|雙|兩隻|左|右)$/.test(prev)) return true;
  if (word === "洗手" && /^(?:間|液|盆|台|枱|碗)/.test(next)) return true;
  // 手打牛丸 is a menu label. 用手打佢 describes an action with a hand.
  if (word === "手打") {
    if (/^(?:魚蛋|牛丸|牛肉丸|墨魚丸|蝦丸|丸|肉丸|魚丸|魚片|魚蓉|烏冬|麵|拉麵)/.test(next + after)) return false;
    if (/^(?:用|左|右|舉|隻|雙|兩|一|伸|徒|揮|反|空)$/.test(prev)) return true;
    return !(final(next) || /^(?:純|字|全部|全篇|人手)$/.test(prev) || /^(?:出嚟|輸入|嘅|㗎|版|字幕|文字)/.test(next + after));
  }
  // 好過分 and 太過分 end in fan6. Leave comparisons such as
  // 好過分手 ("better than breaking up") and 好過分開 intact.
  if ((word === "好過" || word === "太過") && (next === "分" || next === "份")) {
    return final(after) || /^(?:啦|喇|㗎|呀|啊|喎|嘅|囉|咩|啫|嘞|咗|啲|吖|添|先|都|仲|而家|嘢|要求|行為)/.test(after);
  }
  // A block of tofu or a lump of cement is counted with 嚿, not money.
  if (word === "嚿水" && /^(?:豆腐|泥|晶|果|瓜|冰|腫)/.test(next + after)) return true;
  if (word === "講真" && next === "話") return true;
  if (word === "磅重" && (numeral.test(prev) || /^(?:幾多|幾|半|十幾|廿幾|百幾|幾十|百零)$/.test(prev))) return true;
  if (/^(?:呢|嗰|邊)度$/.test(word) && /^(?:門|閘|牆)$/.test(next) && !/^(?:喺|去|嚟|企)$/.test(prev)) return true;
  if (word === "轉左" && !/^(?:路口|前面|向|燈位|街口|行人路)$/.test(prev) && changedItem(next, after)) return true;
  // A prophet (嗰位先知) and finding out only now (而家先知)
  // share the same spelling. Keep the noun after a classifier or 的/嘅.
  if (word === "先知") {
    if (!prev || /^(?:個|位|名|啲|班|眾|一|女|男|係|做|叫|嘅|的|同|問|信|有|見到|話)$/.test(prev)
        || /^先覺/.test(next + after)) return false;
    if (prev === "真人" || prev === "人") return true;
    return pronouns.has(prev) || /(?:而家|依家|頭先|啱啱|今日|琴日|尋日|噚日|聽日|之後|後來|後尾|嗰時|嗰陣|幾時|幾點|點|分鐘|個鐘|個月|星期|以前|之前|最後|終於|完|咗|落|吓|下|睇|試|聽|問|去|到|講|開門|門口|上身|大人)$/.test(prev)
      || /^(?:原來|自己|我|你|佢|係咪|點解|咩事|結果|有冇|點樣|個波)/.test(next + after);
  }
  // 行行出狀元 refers to trades. 行行吓 is a repeated walking verb.
  if (word === "行行" && /^(?:下|吓)$/.test(next)) return true;
  if (word === "開波" && (prev === "踢" || prev === "打")) return true;
  if (word === "打開" && next === "波" && (final(after) || /^(?:㗎|嘅|咩|呀|啊|喎|嗎|架|㗎嘛)$/.test(after))) return true;
  // 中一 in 讀中一 names a school year. In 射中一球 it straddles
  // a result complement (hit) and the following number (one).
  if (/^中[一二三四五六七]$/.test(word)) {
    if (/^(?:射|估|揀|講|答|打|掟|抽|撞|擊|踢|連|其|之|當|途|手|空|獎|買|揸)$/.test(prev)) return true;
    if (/^(?:升|升上|讀|讀緊|讀到|讀完|升讀|由|自從|自|到|上到|入讀|小六|緊)$/.test(prev)) return false;
    if (/^(?:學生|同學|嗰陣|嗰年|嗰時|嗰班|畢業|入學|派位|開學|學期|課程|班主任)/.test(next)) return false;
    return !final(next) && !/^(?:呀|啊|啦|喇|啫|嘅|㗎)$/.test(next);
  }
  // 你好呀 is a greeting. 你好早 and 你好啲未 start with 你 + 好.
  if (word === "你好" && (gradable.has(next) || /^啲(?:未|冇|啦|喇|呀|啊|$)/.test(next + after)
      || /^(?:返|番)(?:啲|未|晒|冇|啦|喇|呀|啊|咗)/.test(next + after))) return true;
  // 家長會嚟接我 is "my parents will come", unlike 開家長會.
  if (word === "家長會" && !/^(?:開|開完|參加|出席|今次|下次|嗰次|去|有|個|完)$/.test(prev)) {
    return /^(?:幫|嚟|來|帶|去|同|話|講|問|要求|反對|想|陪|擔心|支持|鼓勵|接|等|做|唔|畀|俾|睇|知道|收到|叫|覺得|好|買|教|到場)/.test(next);
  }
  // Watching drama (食花生) is a different activity from eating
  // peanuts. Leave the food available for 花生醬 and allergy warnings.
  if (word === "食花生") {
    if (/^(?:等睇戲|睇戲|睇熱鬧)/.test(next + after)) return false;
    return /^(?:醬|糊|糖|油|味|粉|餅|朱古力|酥|米|仁|殼|奶|粥|湯|(?:會|有|會有)?(?:敏感|過敏))/.test(next + after)
      || prev === "一" && next === "就"
      || /^(?:唔|唔可以|唔能夠|唔敢|唔准|唔畀|唔俾|戒)$/.test(prev);
  }
  // In 等幾秒退返出去 the duration ends at 秒. Avoid joining it to 退.
  if (/^秒(?:退|搶|回|殺)$/.test(word) && countsSeconds(prev)) return true;
  // 同人誌 is a fan publication. 同人講 and 同人打機 need the
  // preposition 同 and its object 人 to remain independently clickable.
  if (word === "同人") {
    if (fanCreation.test(next)) return false;
    return /^(?:講|傾|玩|打|食|爭|鬥|合作|相處|見面|拍拖|比|借|分享|夾|交換|一齊|一樣|唔同|唱|做|約|對|買|撞|試|練|轉|跳|踢|用|影|行|鬧|溝通|解釋|討論|道歉|開|商量|講嘢|哋)/.test(next);
  }
  // 得落 after 袋裝 "bagged" belongs to the verb in 個袋裝得落.
  if (word === "袋裝" && /^(?:得落|唔落|唔裝|得晒|唔晒|得多|唔到)/.test(next + after)) return true;
  if (word === "人影") {
    if (/^(?:相|低|到|咗|緊|過|住|吓|片|畀|我|你|佢|個|張|呢|嗰|下|一|兩|條|完)/.test(next)
        && /^(?:有冇|有|冇|叫|搵|幾多|邊個|每|好多人|大家|啲|幾個|第個|要|唔少|同|幫|畀)$/.test(prev)) return true;
    if (/^(?:個|半|見到|睇到|連)$/.test(prev)) return false;
    return /^(?:相|低|片|緊|咗|到|過|住|畀)/.test(next);
  }
  if (word === "門鎖" && /^(?:道|隻|扇|大|房|度|將)$/.test(prev)
      && /^(?:咗|住|好|埋|緊|唔到|得實)/.test(next)) return true;
  if (word === "有種" && /^(?:花|樹|植物|感覺|味|聲|菜|人|方法|東西|嘢)/.test(next)) return true;
  if (word === "退訂" && next === "金") return true;
  if (word === "撳讚" && next === "好" && !/^(?:唔好|多|少|快|慢|難)/.test(after)) return true;
  if (word === "舉個例" && next === "子") return true;
  if (word === "畫畫" && prev === "幅" && /^(?:得|到|咗|緊|喺|成|完)/.test(next)) return true;
  if (word === "唔好" && prev === "好") return true;
  // 叫人 means greeting someone by their title. In 叫人幫手 the
  // person is the object of 叫, followed by what they are asked to do.
  if (word === "叫人") return requestAction.test(next + after);
  if (word === "幾萬" && /^(?:[二三四五六七八九]?十|廿)$/.test(prev)) return true;
  // 人話 is jan4 waa2 "human speech" in 講人話. In 有人話 the verb 話
  // is waa6. The same distinction must apply to the pack's second join.
  if (word === "人話") return /^(?:有|冇|有冇|多|好多人|好少|好多|少|每|咩|乜|邊個|個|位|班|啲|有啲|其他|嘅|人人|一|兩|三|四|五|六|七|八|九|十|幾|外國|自己)$/.test(prev);
  if (word === "就話") return /^[畀俾]$/.test(next);
  // Written 會同 (wui6 tung4) joins two parties. Spoken 會 + 同
  // often means "will ... with", e.g. 我會同佢講.
  if (word === "會同") {
    if (/^(?:警方|政府|有關|相關|主管|當局|其他部門|各部門)/.test(next)) return false;
    return pronouns.has(prev) || pronouns.has(next) || /^(?:唔|仲|點解|點|一定|都|又|先|可能|應該|梗係|聽日|今晚)$/.test(prev)
      || /^(?:邊個|朋友|同事|屋企人|人哋|阿|老細|老師|大家|自己|別人|其他人|以前|原本|上次|平時)/.test(next);
  }
  // 唔同 means different in 好唔同, but negates the following
  // preposition in 我唔同佢玩. Only join the clear adjective uses.
  if (word === "唔同") {
    if (next === "人" && /^(?:講|傾|玩|爭|分|比|打|夾|合|拍拖|行|食|去|住|計較|嘈|嗌)/.test(after)) return true;
    if (pronouns.has(next) || /^(?:意(?!見|思|義|識)|情(?!況|形|節|景|緒)|阿|人哋|邊個|朋友|同事|屋企人|老細|老師)/.test(next)) return true;
    return !(final(next) || /^(?:嘅|㗎|呀|啊|喎|咗|啦|啫|囉|啲|晒|之處|程度|種類|顏色|地方|款式|語言|類型|國家|地區|文化|領域|方面|方[式法向案]|時[間期代]|世界|背景|版本|行業|種族|族[群裔]|角度|形[式狀]|部[份分位門落]|主題|年[代齡紀]|分支|口味|物種|風格|大小|社區|媒體|原因|用途|意見|想法|諗法|睇法|做法|立場|性格|生活|層次|動物|食物|牌子|品[牌種]|公司|學校|階[段層]|系統|結果|情[況形緒]|問題|味道|尺寸|例子|季節|場[合景]|職業|語氣|讀音|材料|食材|功能|選擇|需[要求]|標準|價[錢格值]|[歌書菜衫字詞嘢款版]$|人[士物種]?$)/.test(next)
      || /^(?:好|咁|幾|真係|完全|咩|乜|有啲|好多|各有|各種|非常|太)$/.test(prev));
  }
  // 英文會話班 contains wui6 waa2. In 我會話畀你聽 the same
  // characters are two verbs, wui5 waa6, with separate lookups.
  if (word === "會話") {
    if (/^(班|課|書|練習|考試|課程|教材|能力|技巧|入面)$/.test(next)
        || /(?:語|文|話|日常|練習|學習|商業|基本|教|學)$/.test(prev)) return false;
    return /^[畀俾]$/.test(next) || pronouns.has(prev) || /^(唔|都|又|一定|可能|應該|先|啲|再|點|或者|仲|梗係)$/.test(prev)
      || pronouns.has(next) && after === "知";
  }
  if (word === "點先") return numeral.test(prev) || prev === "幾";
  // Keep 得到 "obtain" intact outside a verb + 得 + 到 construction.
  if (word === "得到") return potentialVerbs.has(prev);
  if (word === "執到") return true;
  if (word === "值得" && /^(?:生命|傷害|護盾|數|魔力|體力|經驗|耐力|防禦|攻擊)$/.test(prev)
      && next === "返" && (numeral.test(after) || /^(?:幾多|一點|少少|半|幾|咁多)/.test(after))) return true;
  if (word === "得返") return /^(?:記|唔記|覺|值唔|捨|唔捨|行|走|做|去|食|睇|搵|聽|買|攞|拎)$/.test(prev)
    || !numeral.test(next) && !/^(?:幾|幾多|一|兩|少少|咁多|呢|嗰|半|最後|十|百|成|我|你|佢|啲|一點)/.test(next);
  if (!/^(睇|聽|搵)到$/.test(word)) return false;
  return clockTime(next, after) || /^(天光|天黑|半夜|凌晨|深夜|幾點|幾時|咁夜)$/.test(next)
    || (untilTime.test(next) && /^(先|都|至|再|啫|呀|啊|喇|[，。!?！？]|$)/.test(after))
    || (next === "好" && /^(攰|眼瞓|辛苦|嬲)$/.test(after))
    || (next === "一半" && /^(就|先|已經|突然|嘅時候|嗰陣)/.test(after));
}

function clothingUse(tokens: readonly {origin: string}[], i: number): Variant | undefined {
  const prev = tokens[i - 1]?.origin ?? "";
  const next = tokens[i + 1]?.origin ?? "";
  const alt = tokens[i].origin === "著";
  if (prev === "瞓" || (/^(唔|得|得唔)$/.test(prev) && tokens[i - 2]?.origin === "瞓")) {
    return alt ? "asleepAlt" : "asleep";
  }
  const subject = /^(已經|又|唔|冇|仲未|未)$/.test(prev) ? tokens[i - 2]?.origin ?? "" : prev;
  if (/^(火|燈|點|燒|撻|蠟燭|盞燈)$/.test(subject) || next === "火") return alt ? "igniteAlt" : "ignite";
  if (prev === "啱" || clothing.test(next) || (/^(緊|咗|住|過|多|返|吓|下|開)$/.test(next)
      && clothing.test(tokens[i + 2]?.origin ?? "")) || (next === "唔" && tokens[i + 2]?.origin === "落")) {
    return alt ? "wearAlt" : "wear";
  }
}

// Both halves of a separated idiom should agree, even when an aspect
// marker intervenes. Keep literal objects such as 飛機票 out of the match.
export function standUpEnding(tokens: readonly {origin: string}[], start: number) {
  if (tokens[start]?.origin !== "放") return;
  const who = start + (tokens[start + 1]?.origin === "咗" ? 2 : 1);
  if (person(tokens[who]?.origin ?? "") && tokens[who + 1]?.origin === "飛機"
      && !/^(?:票|仔|模型|場|餐|師)/.test(tokens[who + 2]?.origin ?? "")) return who + 1;
}

const fruit = /^(?:果|荔枝|提子|桃|李|龍眼|牛油果|芒果|西瓜|梅|橙|柑)$/;
// A line can mention both senses. Stop at the clause boundary.
function nearbyClause(tokens: readonly {origin: string}[], index: number, lookAhead = 5, lookBehind = 5) {
  const left = tokens.slice(Math.max(0, index - lookBehind), index).map(t => t.origin).join("").split(/\p{P}/u).pop() ?? "";
  const right = tokens.slice(index + 1, index + 1 + lookAhead).map(t => t.origin).join("").split(/\p{P}/u)[0];
  return {left, right};
}

function repeatedEffort(tokens: readonly {origin: string; part?: string}[], index: number) {
  const verb = tokens[index - 1];
  return verb && (tentative.has(verb.origin) || potentialVerbs.has(verb.origin) || verb.part === "v")
    && tokens[index]?.origin === "極" && tokens[index + 1]?.origin === "都"
    && /^(?:唔|冇|未|無|[\p{Script=Han}]{1,2}唔)/u.test(tokens.slice(index + 2, index + 5).map(t => t.origin).join(""));
}

// A measuring verb, a degree and a location can all be written 度. Keep
// the location in 喺我度 separate from the action in 畀我度吓.
function measurementUse(tokens: readonly {origin: string; part?: string}[], i: number): Variant | undefined {
  const word = tokens[i]?.origin;
  if (word !== "度" && word !== "量") return;
  const prev = tokens[i - 1]?.origin ?? "";
  const before = tokens[i - 2]?.origin ?? "";
  const next = tokens[i + 1]?.origin ?? "";
  if (prev === "一" && before === word) return word === "度" ? "measure" : "measuring";
  if (word === "度") {
    if (/^(?:門|閘|牆)$/.test(next) && !/^(?:喺|去|嚟|企)$/.test(before)) return "doorCount";
    if (/^(?:呢|嗰|邊)$/.test(prev) || /^(?:喺|去|返|嚟|向|由|響)$/.test(before)
        && (pronouns.has(prev) || tokens[i - 1]?.part === "n")) return "place";
    if (numeral.test(prev) || /^(?:幾|幾多|十幾|廿幾|三十幾|半)$/.test(prev)) {
      if (next === "橋") return "doorCount";
      if (next === "電") return "powerUnit";
      return /^(?:一|1|１)$/.test(prev) ? "degreeUnit" : "degrees";
    }
  }
  if (/^(?:吓|下|緊|咗|一|完|體溫|身高|血壓|體重|長度|闊度|高度|尺寸|溫度|腰圍|距離)$/.test(next)
      || /^(?:把尺|間尺|軟尺|把間尺|捲尺|拉尺|尺)$/.test(prev)) return word === "度" ? "measure" : "measuring";
  if (word === "量" && /^(?:個|啲|嘅|總|分|重|份|數|容|流|用|力|大|少)$/.test(prev)) return "amount";
  if (word === "度" && pronouns.has(prev)) return "place";
}

function penUse(tokens: readonly {origin: string}[], i: number) {
  const {left, right} = nearbyClause(tokens, i);
  if (/(?:支|枝|袋|盒|借|揸|用|買|帶|交|還|攞|拎|搵|放低|有冇)(?:返|咗|住)?$/.test(left)) return "pen";
  if (/^(?:錢|款|數|費用|生意|交易|開支|收入|貸款|債)/.test(right)) return "sum";
  if (/^(?:係|要|寫|畫)?(?:撇|捺|橫|直|點|鈎|鉤|折|向|斜|落筆)/.test(right)
      || /(?:字|寫|畫|筆順|部首|漢字|筆畫)(?:多|少|漏|錯|咗|第|有|幾|最後|第一|[一二三四五六七八九十\d])*$/.test(left)) return "brushStroke";
}

// Check both words in the same window. In 張生, 生 is short for 先生.
// In 呢張太細 or 兩張先生嘅相, 張 is still a classifier.
const possibleTitle = /^(?:生|太|先生|太太|女士|小姐|醫生|律師|教授|老師|校長|教練)$/;
function nameAndTitle(tokens: readonly {origin: string}[], start: number) {
  const name = tokens[start]?.origin;
  const role = tokens[start + 1]?.origin;
  if (name?.length !== 1 || !role || !possibleTitle.test(role)
      || !cantoneseHints.has(name + ":surname") || !cantoneseHints.has(role + ":title")) return false;
  const prev = tokens[start - 1]?.origin ?? "";
  if (numeral.test(prev) || /^(?:呢|嗰|邊|每|幾|第|隻|匹|頭|全|成|各|本|上|下)$/.test(prev)) return false;
  if (role !== "生" && role !== "太") return true;
  const next = tokens[start + 2]?.origin ?? "";
  return final(next) || /^(?:你|您|佢|早晨|早唞|唔該|多謝|請|好耐|喺|嚟|去|到|返|有冇|係咪|話|同|嘅|呀|啊|呢|啱啱|今日|聽日|而家)/.test(next)
    || /^(?:買|訂|揀|約|留|拎|打|畀|俾|帶|問|講|覆|寄|交|搵)咗/.test(next + (tokens[start + 3]?.origin ?? ""));
}

export function cantoneseUsage(written: readonly {origin: string; part?: string; basicForm?: string; jyutping?: string}[], index: number): Variant | undefined {
  const tokens = asUsual(written);
  const word = tokens[index]?.origin;
  const previous = tokens[index - 1]?.origin ?? "";
  const next = tokens[index + 1]?.origin ?? "";
  const beforePrevious = tokens[index - 2]?.origin ?? "";
  if (word?.length === 1 && (previous === "姓" && cantoneseHints.has(word + ":surname") ||
      nameAndTitle(tokens, index))) return "surname";
  if (previous.length === 1 && nameAndTitle(tokens, index - 1)) return "title";
  if (word && next === "唔" && word !== "得") {
    const echo = questionEcho(word, tokens[index + 2]?.origin ?? "");
    if (echo) return `echo:${echo.surface}`;
  }
  switch (word) {
    case "殘局": {
      const {left, right} = nearbyClause(tokens, index);
      if (/(?:執|收拾|收拾個)$/.test(left)) return "aftermath";
      if (/棋/.test(left + right)) return "chessEndgame";
      if (/(?:[一二兩三四五\d][打對][一二兩三四五\d]|打|贏|輸|反殺|隊友)(?:嗰|呢|個|嘅)*$/.test(left)
          || /^(?:一打|[1-5]v[1-5]|交畀隊友)/i.test(right)) return "clutchRound";
      break;
    }
    case "返台": {
      const {left, right} = nearbyClause(tokens, index);
      if (/(?:飛|搭飛機|機票|放假|過年|下個禮拜|下星期|下個月|移民)$/.test(left)
          || /^(?:探親|探屋企人|過年|機票|航班|讀書|定居|簽證)/.test(right)) return "returnToTaiwan";
      break;
    }
    case "破防":
      if (/(?:睇到|聽到|笑到|即刻|咁快就|我|你|佢|真係|直接)$/.test(nearbyClause(tokens, index).left)) return "hitANerve";
      break;
    case "落場": {
      const {left, right} = nearbyClause(tokens, index);
      if (/(?:親自|一齊|幾時|可以|有冇人|唔敢|想|輪到我|叫我)$/.test(left)
          || /^(?:一齊|打波|踢波|比賽|玩|打|踢|幫手|試|練|跑)/.test(right)) return "takePart";
      break;
    }
    case "屈人": {
      const {left, right} = nearbyClause(tokens, index);
      if (/^(?:畀錢|俾錢|交錢|請食飯|請飲嘢|[一二兩三四五六七八九十百千萬\d]+蚊)/.test(right)) return "extort";
      if (/(?:咪|唔好|亂咁|又|就|成日)$/.test(left) || /^(?:出貓|偷|講大話|整爛|作弊)/.test(right)) return "accuseUnfairly";
      break;
    }
    case "殺到":
      // 到 dou3 marks arrival in 殺到嚟. A kill count uses resultative dou2.
      if (/^(?:幾多|最多|[一兩二三四五六七八九十廿百\d]+(?:個|隻|人|件))/.test(nearbyClause(tokens, index).right)) return "scoredKills";
      break;
    case "有味": {
      const {left} = nearbyClause(tokens, index);
      if (/(?:落|加).*(?:鹽|糖|醬|調味)|(?:湯|味道|餸|食落|肉|食物)(?:先|就|夠|好|幾|至|都)*$/.test(left)) return "hasFlavour";
      if (/(?:聞|毛巾|間房|對鞋|襪|垃圾|件衫|廁所)/.test(left)) return "smells";
      break;
    }
    case "芒":
      if (/^(?:稻|小麥|麥|穀|禾)$/.test(previous) || /^(?:草|刺|種)/.test(next)) return "grainAwn";
      if (!/^果/.test(next) && (/^(?:個|換|爆|爛|電話|手機|電腦|平板|部|細|大|刮花|花咗)$/.test(previous)
          || /^(?:爆|花咗|壞|熄|光度|貼|裂|暗|着|閃)/.test(next))) return "displayScreen";
      break;
    case "手掣": {
      const {left, right} = nearbyClause(tokens, index);
      if (/(?:拉|放|鬆|泊車|手剎|架車|開車)(?:咗|開|好|低|起|返)?$/.test(left)) return "handbrake";
      if (/(?:隻|駁|打機|打電動|遊戲|藍牙|連接|玩)/.test(left) || /^(?:駁|連|玩)/.test(right)) return "gamepad";
      break;
    }
    case "回帶": {
      const {left, right} = nearbyClause(tokens, index);
      if (!/(?:錄音帶|錄影帶|卡式帶)/.test(left)
          && (/(?:片|直播|影片|重播|自己)/.test(left) || /^(?:睇|聽|到|返)/.test(right))) return "reviewClip";
      break;
    }
    case "打氣": {
      const {left} = nearbyClause(tokens, index);
      if (/(?:輪胎|車胎|單車|架車|氣球|水泡|個波|個籃球|個足球)(?:要|要再|去)?$/.test(left)
          || /^(?:筒|泵|機)/.test(next)) return "inflate";
      break;
    }
    case "抽水": {
      const {left, right} = nearbyClause(tokens, index);
      if (/^(?:泵|機|馬桶|喉|站|管|工程)/.test(right) || /(?:水浸|積水|入晒水|水塘|魚缸|地庫|水泵|水井|消防)/.test(left)) return "pumpWater";
      if (/^(?:賣廣告|宣傳|賺錢|賣嘢)/.test(right) || /(?:廣告|品牌|商家|借勢|借單新聞)/.test(left)) return "cashIn";
      if (/(?:趁機|留言|網民|網友|仲嚟|又嚟|講笑|輸咗|贏咗|恥笑|嘲笑)/.test(left)) return "takeDig";
      break;
    }
    case "泵": if (previous === "抽水" || previous === "水") return "waterPump"; break;
    case "屈":
      if (person(next)) {
        if (/^(?:請|畀錢|俾錢|做埋|買嘢|找數)/.test(nearbyClause(tokens, index + 1).right)) return "pressure";
        if (!/^(?:隻|條|手|腳|個頭|膝|身|手指|膊頭)/.test(tokens[index + 2]?.origin ?? "")) return "frame";
      }
      break;
    case "款":
      if (/^(?:呢|嗰|邊|新|舊|幾|另一|同|每)$/.test(previous)
          || numeral.test(previous) && /^(?:鞋|衫|手機|電話|產品|遊戲|機|顏色|味道)/.test(next)) return "model";
      break;
    case "夾":
      if (next === "親" || /^(?:門|車門|道門)$/.test(previous)) return "pinched";
      if (/^(?:餸|菜|肉|魚|畀|俾)/.test(next) || previous === "自己" && final(next)) return "pickFood";
      if (/^(?:好|幾|咁|唔|最|非常)$/.test(previous) || next === "唔" && tokens[index + 2]?.origin === "夾") return "matched";
      break;
    case "通": {
      const {left} = nearbyClause(tokens, index, 0, 8);
      if (/(?:諗|想|講)[得唔]?$/.test(left)) return "figureOut";
      if (/(?:打(?:咗?[幾一兩三四五六七八九十\d]+次)?|接|駁|言語|電話|路|水管|水渠|鼻|喉|渠)(?:終於|仲|都)?[得唔]?$/.test(left)) return "getThrough";
      break;
    }
    case "水泡": {
      const {left, right} = nearbyClause(tokens, index);
      if (/(?:腳|手指|著鞋|着鞋|行到|磨到|燙到|起咗|生咗|挑穿|整穿)/.test(left)) return "skinBlister";
      if (/(?:游水|泳池|泳灘|沙灘|吹脹|落水|帶|借|救生員|套住|攬住)/.test(left + right)) return "swimRing";
      break;
    }
    case "勾": if (/^(?:住|到|爛|穿)/.test(next)) return "caughtOn"; break;
    case "狗仔":
      if (/^(?:隻|養|小)$/.test(previous) || /^(?:吠|搖尾|咬|食狗糧)/.test(next)) return "puppy";
      if (/^(?:偷拍|爆料|影到|跟蹤|拍到|追訪)/.test(nearbyClause(tokens, index).right)
          || /^(?:畀|俾|被)$/.test(previous) && /^(?:影|跟|拍|追)$/.test(next)) return "paparazzi";
      break;
    case "差":
      if (/^(?:仲|淨係|只|就|仲係)$/.test(previous) && /^(?:人|一|兩|幾|少少|半|[三四五六七八九十]|[0-9])/.test(next)) return "shortOf";
      break;
    case "爭": {
      // Spoken zaang1 for a shortfall or a debt. Leave the literary
      // reading in 戰爭, 競爭 and 爭取 to the dictionary.
      const {left, right} = nearbyClause(tokens, index);
      if (/^(?:我|你|佢|人哋)(?:哋)?(?:[一兩二三四五六七八九十百千萬幾\d]|錢|幾多)/.test(right)) return "owe";
      if (/^(?:住|緊|同一|第一)/.test(right) || /(?:幾個人|兩個人|班人)$/.test(left)) return "competeFor";
      if (/^(?:少少|啲|些少)就/.test(right) || next === "啲" && !/仲$/.test(left)) return "almost";
      if (/^(?:少少|啲|幾多|幾遠|[一兩二三四五六七八九十廿幾半\d])/.test(right)) return "shortBy";
      break;
    }
    case "麻雀": {
      const {left, right} = nearbyClause(tokens, index);
      if (/(?:副|砌|洗|摸|打(?:咗|緊|開|完|過|返|吓|下|幾圈|兩圈|一圈|成晚|通宵|幾鋪)?)$/.test(left)
          || /^(?:枱|檯|牌|腳|館|局|友|仔枱|比賽|點打)/.test(right)) return "mahjong";
      if (/^(?:隻|群|啲|養|捉|小)$/.test(previous) || /^(?:食米|飛|叫|喺樹|喺窗)/.test(right)) return "sparrow";
      break;
    }
    case "準":
      if (/^(?:唔|冇|不)$/.test(previous)
        && /^(?:食煙|影相|拍片|攝影|入|出|離開|遲到|飲|食|睇|玩|上|落|帶|攞|用|講|大聲|跑|泊車|去|坐|碰|郁|開|摸|亂|做|行|踢|打|借|留|答|參加)/.test(next)) return "allowed";
      break;
    case "迷":
      if (/^(?:咗|緊|過|晒)?路(?!口|線)/.test(nearbyClause(tokens, index).right)) return "lostWay";
      break;
    case "痕":
      if (/^(?:條|道|撻|刮|花|裂|劃|壓|手指甲|勒|指甲|撞|爪|印)$/.test(previous)) return "scratchMark";
      if (/^(?:好|好鬼|咁|幾|仲|有啲|非常|又|勁|最|唔|好似|止|搲|手|腳|皮膚|頭皮|背脊|眼|身|鼻|喉嚨|咬到)$/.test(previous)
          || /^(?:到|得滯|唔痕|起上嚟)/.test(next)) return "itching";
      break;
    case "口痕": {
      const {left, right} = nearbyClause(tokens, index);
      if (/(?:講|話人|串|多嘴|爆料|問咗|亂噏)/.test(right)) return "urgeToTalk";
      if (/(?:食|肚餓|雪櫃|零食|餅乾)/.test(left + right)) return "urgeToEat";
      break;
    }
    case "起泡":
      if (/(?:芒貼|mon貼|保護貼|啤酒|洗頭水|番梘|梘液|汽水|泡沫|牛奶|奶|蛋白|洗潔精|咖啡|膠紙|油漆)/.test(beforePrevious + previous)) return "foam";
      if (/(?:腳|手|皮膚|腳踭|磨到|燙到|辣到)/.test(beforePrevious + previous)) return "blister";
      break;
    case "like":
      if (/^(?:個|畀|俾|撳|畀個|俾個|點|幾多|好多|攞|求)$/.test(previous)
          || /^(?:咗|返|條|張|個|呢|嗰|數|同埋)/.test(next)) return "socialLike";
      break;
    case "圖":
      if (previous === "張" && (beforePrevious === "cap" || beforePrevious === "咗" && tokens[index - 3]?.origin === "cap")) return "screenGrab";
      break;
    case "mon":
      if (/^(?:住|實|緊|下|吓|到|咗|佢|你|我|人哋)/.test(next)) return "watchClosely";
      break;
    case "匿":
      if (/^(?:喺|埋|入|住|去|咗|緊|吓|下|返|到|邊|好|得|唔)/.test(next)) return "hideAway";
      break;
    case "寸":
      if (/^(?:好|咁|太|仲|最|真係|好鬼|好撚|口|把口)$/.test(previous)
          || previous === "幾" && pronouns.has(beforePrevious) && final(next)) return "snarky";
      if (pronouns.has(next) || /^(?:人|咗|緊|返|爆|親)$/.test(next)) return "taunt";
      break;
    case "梳": if (next === "香蕉" || next === "蕉") return "bunch"; break;
    case "接住": if (/^(?:做|講|唱|玩|讀|打|負責)$/.test(next)) return "takeOver"; break;
    case "刺激":
      if (/皮膚|眼睛|腸胃|鼻|喉嚨/.test(nearbyClause(tokens, index).left + next)) return "irritant";
      if (/^(?:好|咁|幾|最|太|真係|非常|唔)$/.test(previous)) return "thrilling";
      break;
    case "入口":
    case "出口": {
      const {left, right} = nearbyClause(tokens, index);
      const entering = word === "入口";
      if (entering && (/^(?:即|就|即刻)(?:溶|化|香|甜|苦|好味|滑)/.test(right)
          || /(?:一|難|唔敢|唔易)$/.test(left) && /^就/.test(right))) return "tasteFood";
      if (!entering && /(?:講|話|說|嗌)(?:唔|得|咗|埋|返|得唔得)?$/.test(left)) return "speakOut";
      if (/(?:門|閘|號|個|第[一二三四五六七八九十]|站|街|路|正|主要|側|另一|停車場|商場|大廈)$/.test(left)
          && !/(?:貨|產品|商品|廠)主要$/.test(left)) break;
      if (/(?:貨品|商品|貨物|產品|貿易|外國|進口|貨|大量|專門|國外|海外)(?:主要|直接|再|嘅)?$/.test(left)
          || entering && /(?:由|從).{1,6}$/.test(left) && /^(?:㗎|嘅|返|過嚟|嚟|咗|到|$)/.test(right)
          || /^(?:商品|貨物|貨品|產品|牌照|許可證|關稅|商|額|量|貿易)/.test(right)
          || !entering && /^(?:去|到|往)(?:外國|海外|歐洲|日本|內地|美國|中國|英國|香港|世界|其他國家)/.test(right)) {
        return entering ? "importGoods" : "exportGoods";
      }
      break;
    }
    case "今": if (/^(?:鑊|場|局|輪)$/.test(next) || next === "個" && periodWord.test(tokens[index + 2]?.origin ?? "")) return "current"; break;
    case "鑊": if (/^(今|呢|嗰)$/.test(previous) && !/^(?:飯|餸|粥|菜|粉|麵|湯|水)/.test(next)) return "thisTime"; break;
    case "蓋":
      if (/^(?:個|隻|樽|瓶|鑊|煲|鍋|杯|盒|桶|筆|水樽|馬桶|座廁)$/.test(previous)) return "lid";
      if (/^(?:住|上|章|印|好|過)$/.test(next)) return "cover";
      break;
    case "醒起": return "suddenlyRemember";
    case "手打":
      if (/^(?:字|純|篇|文字|全篇)$/.test(previous) || /^(?:出嚟|輸入|版|字幕|文字)/.test(next)) return "typedManually";
      break;
    case "速成": case "倉頡": {
      const {left, right} = nearbyClause(tokens, index);
      if (word === "速成" && /^(?:班|課|訓練|法)/.test(right)) return "accelerated";
      if (/(?:用|裝|打|輸入法|鍵盤|轉用|轉做|倉頡[定同]|速成[定同])(?:咗|緊|開|返)?$/.test(left)
          || /^(?:輸入|打字|鍵盤|碼|[定同](?:倉頡|速成))/.test(right)) {
        return word === "速成" ? "quickInput" : "cangjieInput";
      }
      break;
    }
    case "出":
      if (next === "戲" && separateCantoneseCompound("出戲", previous)) return "filmCounter";
      break;
    case "白":
      if (next === "讀" && separateCantoneseCompound("白讀", previous, tokens[index + 2]?.origin, tokens[index + 3]?.origin)) return "inVain";
      break;
    case "炒粉": {
      const {left, right} = nearbyClause(tokens, index);
      if (/(?:碟|盒|份|買|食|叫|麵|飯|要|河|早餐|牛河定|炒麵定|豉油)$/.test(left)
          || /^(?:加|配|走|轉|好味|好食|落唔落|幾錢)/.test(right)) return "friedNoodles";
      if (/(?:實|一定|考|試|份卷|今次|上次|測驗|比賽|科|成績)/.test(left) || /^(?:喇|咗)/.test(next)) return "failed";
      break;
    }
    case "生肉": case "熟肉": {
      const {left} = nearbyClause(tokens, index);
      if (!/(?:切|砧板|熟食|生熟|雪櫃|牛肉|豬肉|食|煮|燒|魚|擺|刀|菜)/.test(left)
        && (/(?:睇|追|上載|上傳|下載|字幕|翻譯|條片)/.test(left)
          || word === "熟肉" && /(?:等|等緊|等埋|出咗|幾時有|未有)$/.test(left))) {
        return word === "熟肉" ? "subbedVideo" : "rawVideo";
      }
      break;
    }
    case "底": if (/^(?:雞蛋仔|格仔餅|蘿蔔糕|年糕)$/.test(next)) return "batch"; break;
    case "粒":
      if (/^(?:魚蛋|炸魚蛋|咖喱魚蛋|白魚蛋|燒賣|魚蓉燒賣|墨魚丸|丸|牛丸|豬肉丸|糖|藥|藥丸|葡萄|提子|荔枝|星|鈕|花生|波|雞蛋仔|雲吞|種子)$/.test(next)) return "roundItem";
      break;
    case "實":
      if (/^(?:會|係|有|冇|要|得|唔得|識|鍾意|輸|贏|趕得切|炒粉|遲到|嚟|成功|俾|畀|出事|嬲|死|知|明|嚇親)$/.test(next)
          && !/^(?:捉|握|揸|擰|扭|睇|記|綁|捉緊|鎖|扣|企|坐|閂|塞)$/.test(previous)) return "forSure";
      break;
    case "筆": return penUse(tokens, index);
    case "吉":
      if (/^(?:位|枱|檯|凳|碗|碟|杯|盒|樽|罐|舖|鋪|房|單位|車|的士|座位|嘅|緊)$/.test(next)
        || /^(?:位|枱|檯|凳|碗|碟|杯|盒|樽|罐|舖|屋|房|單位|車)$/.test(previous) && final(next)) return "vacant";
      break;
    case "撈":
      if (/^(?:勻|埋|亂|飯|麵|汁|醬)$/.test(next)) return "mixing";
      if (previous === "唔" && (final(next) || /^(?:喇|啦|嘞|囉|咯)$/.test(next)) ||
          /^(?:邊行|邊瓣|乜嘢工)$/.test(next + (tokens[index + 2]?.origin ?? ""))) return "earnLiving";
      if (/(?:水|魚缸|池|河|海|缸|鍋|煲|鑊)(?:入面|裏面|度|邊|底)?$/.test(nearbyClause(tokens, index).left)
          || /^(?:餸|魚|湯渣)$/.test(next)) return "scoopOut";
      break;
    case "磅":
      if (!numeral.test(previous) && /^(?:吓|下|一磅|重咗|咗|完|緊)$/.test(next)) return "weigh";
      break;
    case "角": if (previous === "度" && numeral.test(beforePrevious)) return "angle"; break;
    case "型":
      if (/^(?:進攻|攻擊|防守|防禦|平衡|速度|力量|輔助|支援|全能|實用|簡易|經濟|混合)$/.test(previous)) return "typeSuffix";
      break;
    case "轉機": {
      const {left, right} = nearbyClause(tokens, index);
      if (/(?:有|冇|無|出現|迎來|等到|一個|帶嚟)(?:咗|啲|一啲|一個)?$/.test(left)) return "betterTurn";
      if (/(?:喺.{1,6}|機場|中途|航班|機票|直航|直飛|唔使|要|有冇得|使唔使)$/.test(left)
          || /^(?:時間|嗰陣|要|使唔使|再飛|去|返|等|嘅航班)/.test(right)) return "flightTransfer";
      break;
    }
    case "轉頭":
      if (previous === "一" && /^就/.test(next) || /^(?:望|睇|向|看|一望|一睇|望住)/.test(next)) return "turnHead";
      break;
    case "左":
      if (previous === "轉" && separateCantoneseCompound("轉左", beforePrevious, next, tokens[index + 2]?.origin)) return "typedZo";
      break;
    case "轉":
      if (/^(?:咗|左|過|緊)$/.test(next) && changedItem(tokens[index + 2]?.origin ?? "", tokens[index + 3]?.origin ?? "")) return "switchTo";
      if ((numeral.test(previous) || previous === "幾") &&
          /(?:搭|行|去|嚟|返|走|跑|兜|搬|送|運|接)(?:咗|過|多|埋|多咗)?$/.test(nearbyClause(tokens, index - 1).left)) return "tripCount";
      break;
    case "龍門":
      if (/^(?:個|名|位|做|係|當|換)$/.test(previous) &&
          (/^(?:撲|救|接|頂|踢|企|飛|反應|好勁|受傷|出迎|攞|嚟|呀|㗎|嘅)/.test(next)
            || /^(?:做|係|當|換)$/.test(previous) && final(next) || /^一個飛撲/.test(nearbyClause(tokens, index).right))) return "goalie";
      break;
    case "先生":
      if (/^(?:我|你|佢)$/.test(previous) || previous === "嘅" && pronouns.has(beforePrevious)) return "spouse";
      break;
    case "李":
      if (/^(?:粒|磅|斤|啲|呢啲|嗰啲|食|買|酸|甜|紅|青)$/.test(previous)) return "plum";
      break;
    case "地下":
      if (/^(?:停車場|通道|鐵路|世界|水管|組織|隧道|商場|室|水$)/.test(next)) return "underground";
      if (/^(?:住|撳|去|搭到|落到|搬去)$/.test(previous)) return "groundFloor";
      break;
    case "大力":
      if (/^(?:推|拉|拖|撳|掟|擰|踢|打|揼|揸|壓|敲|搖|掃|搓|閂|撞|拍|踩|掹|抹|射|支持|啲)/.test(next)) return "forcefully";
      break;
    case "開":
      if (next === "直播" || next === "live") return "streaming";
      if (next === "cam") return "turnOnCam";
      if (/^(?:踢|打)$/.test(previous) && next === "波"
          || /^(?:食|飲|用|着|著|買|搭|睇|玩|叫|嗌|聽|讀|做|住|去|幫襯|追)$/.test(previous)
          && /^(?:呢|嗰|邊|乜|咩|同一|幾多|大碼|細碼|中碼)/.test(next)) return "habitual";
      break;
    case "散":
      if (/^(?:吓|下|咗|緊|完|過|一陣|陣|陣間)?步/.test(nearbyClause(tokens, index).right)) return "stroll";
      break;
    case "離":
      if (/^(?:咗|過|完)?婚/.test(nearbyClause(tokens, index).right)) return "divorce";
      break;
    case "追":
      if (/^(?:開|緊|咗|返)?(?:呢|嗰|邊|幾)?(?:個|套|部)?(?:台主|台|臺|劇|動畫|漫畫|小說|連載|主播|直播主|頻道|網紅)/.test(nearbyClause(tokens, index).right)) return "follow";
      break;
    case "提":
      if (pronouns.has(next) && !/^(?:起|上|落|過|出|走)/.test(tokens[index + 2]?.origin ?? "")) return "remind";
      break;
    case "單位": {
      const {left, right} = nearbyClause(tokens, index);
      if (/^(?:有平台|連埋|連平台|出租|放租|放盤|向南|實用面積|幾多呎|租金|樓價|幾房)/.test(right)
          || /(?:睇樓|屋苑|樓盤|住宅|出租|放租|租|買|放售|兩房|三房)(?:緊|咗|呢|嗰|一|個|嘅){0,4}$/.test(left)) return "housing";
      break;
    }
    case "大獎": if (!/^賽/.test(next)) return "prize"; break;
    case "十零": if (next === "歲") return "teenagers"; break;
    case "廿零": if (next === "歲") return "earlyTwenties"; break;
    case "抽":
      if (/^(?:蕉|香蕉|提子|葡萄|鎖匙|荔枝)$/.test(next) && /^(?:一|兩|幾|呢|嗰|成|大|細)$/.test(previous)) return "cluster";
      if (/^(?:中|完|咗|緊|返|埋|多|次|下|吓|過)?(?:[一兩三四五六七八九十幾]?個|份|張|支)?(?:獎|頭獎|尾獎|大獎|籤|號碼|得主|名額|禮物|人上台)/.test(nearbyClause(tokens, index).right)) return "drawLots";
      break;
    case "直落": if (/^[一二兩三四五六七八九十\d]+(?:局|盤|場|鋪|舖|比)/.test(nearbyClause(tokens, index).right)) return "straight"; break;
    case "名": {
      const {left} = nearbyClause(tokens, index);
      if (/(?:第|頭|尾|前|排第|排喺)[一二兩三四五六七八九十廿百千幾\d]+$/.test(left)) return "ranking";
      if ((numeral.test(previous) || previous === "幾")
          && /^(?:參賽者|選手|球員|隊員|學生|老師|職員|乘客|市民|遊客|觀眾|男子|女子|警員|傷者|死者|候選人|得獎者|代表|會員|員工|醫生|護士|義工|小朋友)/.test(next)) return "people";
      break;
    }
    case "場":
      if (/^(?:波|球賽|比賽|決賽|仗|雨|大雨|演出|戲|婚禮|演唱會|直播|遊戲|賽事|考試)$/.test(next)) return "matchCounter";
      if (/^[呢嗰今上每下]$/.test(previous) && /^(?:我|你|佢)(?:哋)?(?:殺到|贏|輸|打成|打得|踢得|入咗幾多球)/.test(nearbyClause(tokens, index).right)) return "fixture";
      if (numeral.test(previous) && /(?:贏|輸|連勝|連敗|打|踢|比賽)(?:咗|完|多|晒)?[一二兩三四五六七八九十\d]+$/.test(nearbyClause(tokens, index).left)) return "fixture";
      if (/^(?:上|下|今|呢|嗰|每|成|尾|頭|幾)$/.test(previous)
          && /^(?:係?邊(?:個|隊)(?:對|贏|輸)|對邊|對手|贏|輸|出線|勝出|落敗|晉級|出局|比數|棄權|踢|打和|平手|開波|打到|打成|決勝|定勝負|[零一二三四五六七八九十幾\d]+比)/.test(nearbyClause(tokens, index).right)) return "fixture";
      break;
    case "單":
      if (previous === "張" && !/^(?:程|人|車|色|面|身|字|一)/.test(next)) return "bill";
      break;
    case "小二": case "小三": {
      const {left, right} = nearbyClause(tokens, index);
      if (/(?:升|升上|讀|讀緊|讀完|讀到|讀過|升讀|入讀|小一|小二|小學|留班重讀)$/.test(left)
          || /^(?:嗰陣|嗰年|嗰時|學生|同學|插班|課程|班主任|生字|數學|英文|開學)/.test(right)) {
        return word === "小二" ? "primaryTwo" : "primaryThree";
      }
      break;
    }
    case "升": case "讀":
      if (word === "升" && next === "咗" && tokens[index + 2]?.origin === "呢" && levelEnd(tokens[index + 3]?.origin ?? "")) return "promote";
      if (word === "升" && (/^(?:咗|到|咗成)?[一二三四五六七八九十廿幾半\d]+(?:度|蚊|個百分點|點|成)/.test(nearbyClause(tokens, index).right)
          || /^(?:氣溫|溫度|物價|股價|樓價|價錢|人工)$/.test(previous))) return "rise";
      if (/^(?:緊|上|完|過|到|咗)?(?:小[一二三四五六]|中[一二三四五六七]|幼稚園|小學|中學|大學|研究院)/.test(nearbyClause(tokens, index).right)) {
        return word === "升" ? "promote" : "inGrade";
      }
      break;
    case "題":
      if (numeral.test(previous) || /^(?:呢|嗰|試|每|幾多|條|道|出|答|做|最後一)$/.test(previous)
          || /^(?:值|要|有|幾多|得|幾|計|答|點做|點計)/.test(next)) return "examItem";
      break;
    case "扣":
      if (/^(?:咗|返|減)?(?:我|你|佢)?[零一二兩三四五六七八九十廿卅百幾多\d]*分(?!鐘)/.test(nearbyClause(tokens, index).right)) return "deduct";
      break;
    case "分": {
      const {left, right} = nearbyClause(tokens, index);
      if (numeral.test(previous) || /^(?:幾|幾多|半|零)$/.test(previous)) {
        if (/^之/.test(right)) return "fraction";
        if (/[點点][零一二兩三四五六七八九十廿卅幾多\d]+$/.test(left)) return "minute";
        if (/^(?:把握|似|熟|真|假|醉)/.test(right)) return "degree";
        if (!/點[零一二兩三四五六七八九十廿卅幾多\d]*$/.test(left)
            && !/^(?:鐘|錢|毫|秒|米|貝|期|店|校)/.test(right)
            && (/考|攞|拎|得|扣|加|畀|俾|差|爭|連追|領先|贏|輸|落後|值|題|試卷|成績|打|總共/.test(left)
              || /^(?:合格|及格|先合格|先至合格|滿分)/.test(right) || previous === "一百")) return "score";
      }
      if (/^(?:唔到|唔出|得出|唔清|得清|辨|清楚|到邊個)/.test(right)) return "tellApart";
      if (/^(?:做|成|開|一半|畀|俾|返|咗|晒|[一兩二三四五六七八九十幾多\d]+份)/.test(right)) return "divide";
      break;
    }
    case "之": if (previous === "分" && numeral.test(beforePrevious)) return "fractionOf"; break;
    case "樓":
      // Spoken final 樓 changes tone in 三樓, 棟樓 and 買樓. Keep
      // the base pronunciation inside 樓上, 樓價 and names.
      if (/^(?:上|下|宇|市|梯|價|層|盤|頂|道|底|先生|小姐|太太)$/.test(next)) break;
      if (numeral.test(previous) || /^(?:幾|幾多|頂|上|落)$/.test(previous)
          || previous === "層" && (numeral.test(beforePrevious) && beforePrevious !== "一"
            || /^(?:幾|幾多|每|成|第)$/.test(beforePrevious))) return "storey";
      if (/^(?:層|買|賣|租|供|睇|收|放|住|交)$/.test(previous)
          || /(?:買|租|供)(?:得起|唔起|到|唔到|咗)$/.test(nearbyClause(tokens, index).left)) return "dwelling";
      if (/^(?:棟|幢|座|大|高|唐|起|拆|對面|隔籬)$/.test(previous)) return "block";
      break;
    case "起":
      if (/^(?:得|唔)$/.test(previous) && /^(?:買|租|供|畀|俾|請)$/.test(beforePrevious)) return "afford";
      break;
    case "棟":
      if (/^(?:樓|大廈|屋|建築|大樓|唐樓)/.test(next)) return "buildings";
      break;
    case "座":
      if (/^(?:樓|大廈|建築|大樓|唐樓|屋苑|山|橋|塔|城堡|雕像|寺廟|教堂|城市)/.test(next)) return "largeStructures";
      break;
    case "較": case "校": {
      // 較高 can simply mean "higher". Only infer an adjustment
      // for a device or control, or an explicit change in settings.
      const {left, right} = nearbyClause(tokens, index);
      if (/^(?:返|好|定|咗|緊|吓|下)?(?:個|部|啲|支)?(?:鬧鐘|音量|聲量|光暗|亮度|冷氣|溫度|震機|靜音|時間掣)/.test(right)
          || /^(?:返)?(?:好|啱|定)(?:咗)?(?:個)?(?:鐘|鬧鐘|時間)/.test(right)
          || /^(?:返|到)?(?:大聲|細聲|光|暗|凍|暖|鬆|緊)(?:啲|少少)/.test(right)
          || /(?:鬧鐘|音量|亮度|冷氣|溫度)$/.test(left) && /^(?:到|咗|定|好|高啲|低啲)/.test(right)) {
        return word === "校" ? "adjust" : "adjustAlt";
      }
      if (word === "校" && (/^(?:返|轉|留|同|全|本|離|間|入|出|我哋|每|母)$/.test(previous)
          || /^(?:門|門口|內|外|舍|報|運會|服|隊|友|規|徽|歌|慶|董)$/.test(next)
          || /^(?:咗|過|緊)$/.test(previous) && /^(?:轉|返|離|入)$/.test(beforePrevious))) return "school";
      break;
    }
    case "朕": case "浸": {
      // 一朕味 (also written 一浸味) is a whiff. In 浸水 and
      // 浸冬菇 the verb keeps its normal third tone.
      const {right} = nearbyClause(tokens, index);
      if (/^(?:有|冇|一|成|嗰|呢|陣|好大|大|有一|聞到)$/.test(previous)
          && /^(?:(?:燶|汗|臭|霉|腥|怪|香|魚|酒|煙|膠|藥|油|油漆|榴槤|咖啡|好大|好濃)?味|臭氣|香氣)/.test(right)) return word === "朕" ? "whiff" : "whiffAlt";
      if (word === "浸" && /^(?:吓|一|咗|緊|住|過|喺|水|浴|腳|衫|米|幾耐|冬菇|豆)/.test(next)) return "soak";
      break;
    }
    case "味": {
      const {left} = nearbyClause(tokens, index);
      if (/^(?:餸|菜)$/.test(next) || (numeral.test(previous) || previous === "幾")
          && /^(?:煮|整|叫|嗌|食|炒)$/.test(beforePrevious)) return "dishes";
      if (/(?:陣|浸|朕|聞到|聞落|聞到有)(?:香水|油漆|榴槤|咖啡|酒|藥|膠|油|魚|好大|好濃|怪怪哋嘅)?$/.test(left)
          || /^(?:燶|焦|臭|香|汗|煙|怪|霉|腥)$/.test(previous)) return "scent";
      if (/^(?:咩|乜|隻|冇|有|重|淡|濃|甜|酸|苦|辣|鹹|咸|原|朱古力|士多啤梨|抹茶|檸檬|雲呢拿|芒果)$/.test(previous)) return "taste";
      break;
    }
    case "怪":
      if (/^(?:隻|啲|打|刷|小|召喚|殺|清|出|引|拉|群|堆)$/.test(previous) && !/^(?:味|聲|事|人|獸)/.test(next)) return "monster";
      if (person(next) || /^(?:晒|罪|自己)/.test(next)) return "blame";
      if (/^(?:好|幾|有啲|咁|好似|太|真係|陣|朕|浸|有|覺得|啲|更加|最|好鬼)$/.test(previous)
          || /^(?:味|聲|事|問題|人|怪)/.test(next)) return "oddity";
      break;
    case "聞":
      if (/^(?:落|到|吓|下|過|緊|唔到|唔出|唔聞|一聞)/.test(next)
          || /^.{0,4}(?:味|氣味|香|臭)/u.test(nearbyClause(tokens, index).right)) return "sniff";
      break;
    case "秒": {
      // A duration can also end in 咗 or precede a pronoun. Require a
      // combat action or a passive marker before the verb.
      if (countsSeconds(previous)) break;
      const tail = next + (tokens[index + 2]?.origin ?? "");
      if (/^(?:咗|晒|哂|到|唔到)?(?:佢|我|你|對面|敵人|人哋|隻怪|隻王|個王|個敵人|隻怪物|隻[Bb]oss)/.test(tail)
        || /^(?:畀人|俾人|一槍|一刀|一招|一下|直接|一嘢|畀佢|俾佢)$/.test(previous)
        || beforePrevious === "一" && /^(?:槍|招|刀|嘢|下)$/.test(previous)
        || /^(?:畀|俾)$/.test(beforePrevious) && person(previous)) return "instantKO";
      break;
    }
    case "抵": {
      const following = next + (tokens[index + 2]?.origin ?? "");
      if (/^(?:鬧|打|罰|讚|[俾畀]|[我你佢](?:死|[俾畀]|輸|贏|冇|咁))/.test(following)) return "deserve";
      if (/^(?:得住|唔住|唔順|抗|禦|擋|住)/.test(following)) return "withstand";
      if (/^(?:好|幾|超|最|仲|真係|絕對|咁|好鬼|都|勁|價|嘅確|唔係咁)$/.test(previous)
          || next === "唔" && tokens[index + 2]?.origin === "抵" || previous === "唔" && beforePrevious === "抵"
          || /^(?:食|買|玩|用|到爛|過|啲|好多)/.test(following)) return "bargain";
      break;
    }
    case "九成":
      if (/率|命中|分數|得返|淨返|充到|入面有|大約有|達到|超過|答啱|中咗/.test(nearbyClause(tokens, index).left)
          || /^(?:人|玩家|參加者|選手|受訪者|嘅人|時間|功力|把握|機會|半|滿)/.test(next)) return "ninety";
      break;
    case "率":
      if (/^(?:領|先|隊|眾)/.test(next)) return "lead";
      if (/^(?:勝|爆擊|暴擊|失敗|升學|合格|命中|準確|失業|射擊|成功|利用|機會|出席|回覆|使用|佔有|成長|增長|參與|生育|收視|點擊|死亡|支持|普及|更新|頻|錄取|犯錯|效)$/.test(previous)) return "rate";
      break;
    case "偈":
      if (/^(?:車|副|開|撻|熄|打死|引擎)$/.test(previous) || /^(?:油|聲|頭|車)/.test(next)) return "motor";
      if (/傾|句|冇|有|咩|兩嘴/.test(nearbyClause(tokens, index).left) || /^(?:傾|好傾)/.test(next)) return "chat";
      break;
    case "裝": {
      const {right} = nearbyClause(tokens, index);
      if (/^(?:唔知|唔識|死|病|傻|作|可憐|好似|睇唔到|聽唔到)/.test(right)) return "feign";
      if (/^(?:件|套|執|換|出|神|齊|刷|掉|配|買|賣|爆|執到)$/.test(previous)
          || /^(?:加|有冇加|屬性|幾多級|滿級|升級)/.test(right)) return "gear";
      if (/^(?:得落|唔落|得晒|唔晒|滿|得多|得幾多|落去|唔裝得落|水|衫)/.test(right)
          || /^(?:袋|箱|喼|樽|杯|盒|櫃|背囊|背包)$/.test(previous) && /^(?:咗|到|得|唔|住|緊|嘢|幾多)/.test(next)) return "contain";
      break;
    }
    case "溫":
      if (/^(?:水|奶|茶|咖啡|食物|度|暖|泉|和|柔|熱|室|馨|差)/.test(next)) return "warm";
      if (/^(?:書|緊|完|習|數|中文|英文|日文|考試|測驗|功課|一|吓)/.test(next)) return "revise";
      break;
    case "幕": if (numeral.test(previous) || /^(?:嗰|呢|一|第|最後|第一|每|成|幾多)$/.test(previous)) return "scene"; break;
    case "執": {
      const {right} = nearbyClause(tokens, index);
      if (/^(?:到(?:半夜|夜晚|天光|幾點)|(?:緊|咗|埋|好|定|吓|下|完)?(?:屋|枱|房|行李|嘢|床|半日|張枱|個廳))/.test(right)) return "tidy";
      if (/^(?:到|走|起|返|低|唔到|咗|把|件|支|粒|條|個|隻|槍|裝備)/.test(right)) return "pickUp";
      break;
    }
    case "種": {
      if (numeral.test(previous) || /^(?:嗰|呢|咁|幾|邊|各|某|咩|乜|每|嗰幾|有|多|兩三|幾多)$/.test(previous)) return "kind";
      const {right} = nearbyClause(tokens, index);
      if (/^(?:咗|緊|過|埋|吓|咩|一|兩|幾|棵|盆|啲|多|粒|隻){0,5}(?:花|樹|草|蔥|菜|瓜|米|生菜|青菜|番茄|菜心|種子|蔬果|蔬菜|水果|植物|稻米|水稻|薯仔)/.test(right)
          || /^(?:咗|緊|過|植|田|喺|落去|出嚟)/.test(next)) return "plant";
      break;
    }
    case "菜":
      if (/^(?:道|點|叫|嗌|整|煮|餸|試|上|配|招牌|主|家常|拎手|拿手)$/.test(previous)) return "course";
      if (/^(?:日本|韓國|泰國|越南|廣東|潮州|四川|上海|北京|法國|意大利|印度|西|中|家鄉)$/.test(previous)) return "cuisine";
      if (/^(?:食|買|炒|摘|切|洗|賣|落|種|棵|條|斤|青|灼|淥|菜|啲|碟|包|扎|把|根|蔬)$/.test(previous)
          || /種(?:咗|緊|過|咩|幾多|幾|種){1,4}$/.test(nearbyClause(tokens, index).left)) return "greens";
      break;
    case "坐":
      if (/^(?:火車|巴士|車|地鐵|港鐵|的士|飛機|船|渡輪|小巴|電車|輕鐵|高鐵|纜車)/.test(next)) return "rideOn";
      break;
    case "彈": {
      const {left, right} = nearbyClause(tokens, index);
      if (/^(?:緊|過|咗|埋|吓|起|一首|首|啲|支|隻|段){0,3}(?:琴|結他|吉他|鋼琴|電子琴|古箏|琵琶|豎琴|樂器|貝斯|歌|曲|音階|和弦)/.test(right)
          || /(?:琴|結他|吉他|鋼琴|古箏|曲|首歌)(?:好|難|易|點|識|畀我|我唔識)?$/.test(left)) return "playMusic";
      if (/^(?:咗|返|咗返)?(?:出去|出嚟|出大廳|去主頁|去首頁)/.test(right) && /game|機|遊戲|程式|一入|畫面|打打吓|開局/i.test(left)) return "kickedOut";
      if (/^(?:返|起|出|走|開|入|落|上|嚟|過去|埋去)/.test(right) || /波|籃球|乒乓球|撞牆/.test(left)) return "bounce";
      if (/^(?:粒|發|排|匣|盒|槍|子|補|上|換|裝|入|射|冇|有冇|換緊|子彈)$/.test(previous)
          || /(?:冇晒|用晒|打晒|淨返|[換上補裝][緊咗]|支槍仲有)$/.test(left)) return "ammo";
      break;
    }
    case "迫": case "逼":
      if (next === "近") break;
      if (pronouns.has(next) || /^(?:人|人哋|自己|大家|小朋友)$/.test(next)) return word === "迫" ? "force" : "forceAlt";
      if (/^(?:好|咁|太|好鬼|幾|勁|有啲|好似好|仲|超|車廂|架車)$/.test(previous)
          || /^(?:滿|到爆|到郁)/.test(next)) return word === "迫" ? "crowded" : "crowdedAlt";
      break;
    case "核":
      if (previous === "粒" || fruit.test(previous)
          || previous === "冇" && (fruit.test(beforePrevious) || fruit.test(next))) return "fruitPit";
      break;
    case "粉絲": {
      const {left, right} = nearbyClause(tokens, index);
      if (/忠實|超級|頭號|開騷|歌手|歌迷|演唱會|追蹤|帳號|支持|偶像|球迷|觀眾|影相|簽名|留言|見面會/.test(left + right)
          || /(?:同|約)(?:咗|啲|班|一班)?$/.test(left) && /^(?:一齊|食飯|見面|傾|影|玩|打機)/.test(right)
          || /^(?:團|專頁|人數|數量|數目)/.test(right)) return "supporter";
      if (/煮|炒|蒸|食|碗|包|煲|蒜蓉|扇貝|蝦|蟹|湯|浸|煎|米粉|豆腐/.test(left + right)) return "noodles";
      if (/係.+嘅?$|[萬千](?:個)?$|嘅$/.test(left)) return "supporter";
      break;
    }
    case "尿袋": {
      const {left, right} = nearbyClause(tokens, index);
      if (/導尿|尿喉|排尿|尿液|尿管|小便/.test(left + right)) return "drainage";
      if (/電|手機|電話|平板|充滿|叉滿|叉飽/.test(left + right)) return "powerBank";
      if (/醫院|護士|病人|病房|手術|護理/.test(left + right)) return "drainage";
      if (/出街|出門|借|帶|旅行|租/.test(left)) return "powerBank";
      break;
    }
    case "叉": {
      const tail = tokens.slice(index + 1, index + 5).map(t => t.origin).join("");
      if (/^(?:返|緊|咗|住|定|埋|好|吓|下|一陣|陣|足|唔到|滿|飽|到|多|少少|啲){0,3}(?:電|部手機|部電話)/.test(tail)
        || /^(?:手機|電話|電池|尿袋|部機|平板)$/.test(previous) && /^(?:緊|咗|滿|飽|唔到|好)/.test(tail)) return "charge";
      if (/^(?:支|把|隻|刀|膠|餐|有冇)$/.test(previous) || /^(?:同刀|同匙羹|嚟食)/.test(tail)) return "fork";
      break;
    }
    case "親":
      if (/^(?:好|幾|咁|好鬼|最|仲|唔係咁|特別)$/.test(previous)) return "closeTo";
      if (/^(?:都|就|又|一定|總係|佢都)$/.test(next) || /^(?:見|食|飲|睇|去|嚟|玩|講|打|返|開|出|聽|行|用|遇到)$/.test(previous)) return "eachTime";
      if (/^(?:嚇|跌|撞|踢|扭|跣|整|焫|辣|𠝹|篤|夾|刮|咬|燙|拗|傷|嗆|絆|仆)$/.test(previous)) return "injury";
      if (/^(?:過|啲)$/.test(next)) return "closeTo";
      break;
    case "同人":
      if (fanCreation.test(next)) return "fanWork";
      break;
    case "畫":
      if (/^(?:幅|張|呢幅|嗰幅|掛|買|賣|油|水彩|國|幅幅)$/.test(previous)) return "painting";
      if (/^(?:咗|緊|吓|出嚟|完|到|得|過|埋|好|返|幅|隻|條|個|咩|同人|圖)/.test(next)
          || /^(?:學|想|要|鍾意|識|唔識|可以|喺度|照住|幫我)$/.test(previous)) return "draw";
      break;
    case "槍":
      if (numeral.test(previous) || /^(?:幾|每|第幾|半|多|嗰|呢|補|中)$/.test(previous)) return "shot";
      if (/^(?:支|把|枝|手|機|步|狙擊|開|拎|拔|換|執|揸|冇|有|真|玩具)$/.test(previous)
          || /^(?:射|開火|入面|冇晒|冇哂|裝彈|冇彈|冇子彈|上膛)/.test(next)) return "gun";
      break;
    case "轉數快":
      // 用轉數快 is the payment service. A quick mind has the same
      // spelling. Avoid treating 轉數快過數 as a comparison.
      if (!/^(?:用|收|接受|開通|入|撳|揀|登記|支援)$/.test(previous)
          && !/^(?:過數|畀|俾|付款|入數|收款|戶口|轉賬|轉帳|識別碼|服務|交易|功能)/.test(next)
          && (person(previous) || /^(?:腦|個人|真係|咁|好|夠|幾|仲|唔夠|反應)$/.test(previous)
            || next === "過" && person(tokens[index + 2]?.origin ?? ""))) return "quickWit";
      break;
    case "極": if (repeatedEffort(tokens, index)) return "repeated"; break;
    case "都": if (previous === "極" && repeatedEffort(tokens, index - 1)) return "still"; break;
    case "放飛機":
      if ((person(previous) || final(previous) || /^(?:畀人|俾人|成日|又|再|咪|唔好|唔會|畀|俾|唔準|唔好再)$/.test(previous))
          && !/^(?:仔|模型|比賽|遊戲|票)/.test(next)) return "noShow";
      break;
    case "飛機":
      if (standUpEnding(tokens, index - (beforePrevious === "咗" ? 3 : 2)) === index) return "ditched";
      break;
    case "一場":
      if (/^(?:大雨|雨|雪|風雨|暴雨)$/.test(next)) return "downpour";
      if (/^(?:戲|電影|騷|演出|音樂會|演唱會)$/.test(next)) return "showing";
      if (/^(?:波|比賽|比拼|賽事|遊戲)$/.test(next) || /^(?:贏|輸|踢|玩)$/.test(previous)
          || /^(?:定(?:勝負|輸贏)|對邊|邊個對|邊隊對|開波)/.test(nearbyClause(tokens, index).right)
          || previous === "多" && /^(?:踢|玩|打|贏|輸)$/.test(beforePrevious)
            && (final(next) || /^(?:呀|啊|啦|喇|先|就|好唔好|得唔得)$/.test(next))) return "match";
      break;
    case "記":
      if (next === "低" || next === "錄") return "jot";
      if (/^(?:實|唔|錯|得|住|返|起|清楚|咗|好|晒|牢|到|個|一)$/.test(next)
          || /^(?:易|難|好易|好難|點|要|唔|再|幫我|我|你|佢)$/.test(previous)) return "recall";
      break;
    case "漏":
      if (/^(?:聽|寫|睇|講|打|抄|數|計|填|睇到|記|影|譯|買|帶|拎|攞|讀)$/.test(previous)) return "omit";
      break;
    case "氹":
      if (/^(?:水|個|一個|大|細|落|落咗|入|跌落)$/.test(previous)) return "pool";
      if (person(next) || next === "氹" || previous === "氹" || /^(?:返|番|好|下|吓|到|咗|緊|住|細路|個仔|個女)$/.test(next)) return "coax";
      break;
    case "呵":
      if (person(next) || /^(?:返|番|下|吓|咗|緊|住|細路)$/.test(next)) return "comfort";
      break;
    case "假":
      if (/^(?:放|請|攞|補|有|冇|有冇|銷|年|病|事|婚|產|暑|寒|長|公|例|日|星期|個月|半日|兩日|一日)$/.test(previous)
          && !/^(?:貨|錢|嘢|名|話|相|新聞|鈔票|人|手|髮|證)/.test(next) || next === "放") return "holiday";
      if (/^(?:貨|錢|嘢|名|話|相|新聞|鈔票|人|手|髮|證|嘅)$/.test(next) || /^(?:真定|真係|好|咁|係)$/.test(previous)) return "falsehood";
      break;
    case "請": case "放":
      if (word === "放" && standUpEnding(tokens, index) !== undefined) return "ditch";
      if (word === "放" && previous === "假" && /^(?:有|冇|有冇|日)$/.test(beforePrevious)) return "timeOff";
      if (/^(?:咗|緊|過|埋|完)?(?:[一兩三四五六七八九十幾半]+(?:個星期|個月|日|年))?(?:病|年|事|長|暑|寒)?假(?!貨|名|相|嘢)/.test(
        tokens.slice(index + 1, index + 7).map(t => t.origin).join("")
      )) return word === "放" ? "timeOff" : "requestLeave";
      break;
    case "唔":
      if (previous.length === 1 && /^\p{Script=Han}$/u.test(previous) && previous !== "唔" &&
          // 做唔做得嚟 and 考唔考到 ask as well.
          (previous === next || next.length > 1 && next.startsWith(previous) && !/^(?:[我你佢人]|得意$|會議$)/.test(next) || questionEcho(previous, next) || previous === "得" && next === "得閒" || previous === "記" && next === "記得"
            || previous === "好" && /^好[食睇聽玩]$/.test(next))) return "either";
      break;
    case "收到":
      if (/^(?:未|仲未|冇|已經|有冇|啱啱|啱先|一早|尋日|琴日|有|想)$/.test(previous)
          || /^(?:銀行|學校|公司|政府|醫院)(?:嘅)?(?:通知|通告|電郵|電話|信|短訊)/.test(nearbyClause(tokens, index).right)
          || person(next) || /^(?:嗰|呢|件|個|張|封|份|條|筆|啲|一|晒|未|咗|信|錢|貨|通知|消息|短訊|電郵|電話|禮物|驗證碼)/.test(next)) return "receive";
      break;
    case "搵":
      if ((numeral.test(next) || /^(?:幾萬|幾千|千幾|萬幾|百幾|幾多)$/.test(next))
          && (/^(?:個月|每月|每個月|一年|一日|月|每年|日|每個鐘|個鐘)$/.test(previous)
          || /^(?:萬|千|百|蚊|錢|元)/.test(tokens[index + 2]?.origin ?? ""))) return "earn";
      break;
    case "幾":
      if (/^(?:[二三四五六七八九]?十|廿)$/.test(previous) && /^[萬千百蚊個年日人歲張間場粒隻架次分鐘米本條件杯碗]$/.test(next)) return "odd";
      if (/^[萬千百]$/.test(next)) return "several";
      if ((gradable.has(next) || /^(?:好|搞笑|正|型|舒服|複雜|得閒)$/.test(next))
          && (/^(?:都|真係|好似|其實|又|仲|都算|算|估唔到|睇落)$/.test(previous)
          || !/^(?:有|睇吓|知|問|到底|究竟|睇下)$/.test(previous)
            && /^(?:喎|噃|㗎喎|吖|啫|嘅|啦|囉|㗎|[。！!])/.test(tokens[index + 2]?.origin ?? ""))) return "quite";
      if (/^(?:個|日|個月|年|個鐘|分鐘|秒|星期|次|間|本|隻|件|條|張|舊|杯|碗|粒|場|句)$/.test(next)
          && (/^(?:遲|早|呢|嗰|過多|過咗|隔|前|後|好|淨係|再過|再等|再|等多|畀多|俾多)$/.test(previous)
            || previous === "多" && /^(?:等|畀|俾|再|過)$/.test(beforePrevious)
            || !/[?？]/.test(tokens.slice(index + 2, index + 7).map(t => t.origin).join(""))
              && (previous === "有" && /^(?:我|我哋|仲|都|淨係)$/.test(beforePrevious)
                || previous === "咗" && /^(?:買|睇|等|識|玩|講|試|做|去|寫|訂|放|請)$/.test(beforePrevious)))) return "several";
      break;
    case "萬幾": if (numeral.test(previous)) return "moreTenThousands"; break;
    case "千幾": if (numeral.test(previous)) return "moreThousands"; break;
    case "百幾": if (numeral.test(previous)) return "moreHundreds"; break;
    case "一陣":
      if (/^(?:雨|風|聲|笑聲|掌聲|香味|味)$/.test(next)) return "burst";
      if ((pronouns.has(next) || /^(?:再|先|就|見|返|返嚟|記住|要|仲要|去|打|過嚟|畀|俾|嚟|會|食飯)$/.test(next))
          && (final(previous) || pronouns.has(previous) || /^(?:咁|不如|如果|話|話說)$/.test(previous))) return "later";
      break;
    case "多":
      if ((potentialVerbs.has(previous) || /^(?:留|休息|要|等|加|煮|畀|俾)$/.test(previous))
          && (numeral.test(next) || /^(?:一場|一陣|啲|幾|陣|次|陣間|個|陣先|兩個)$/.test(next))) return "extra";
      break;
    case "頓":
      if (/^(?:呢|嗰|一|兩|幾|每)$/.test(previous) &&
          (/^(?:飯|早餐|午餐|晚餐|早飯|午飯|晚飯|大餐)$/.test(next) || /(?:鬧|打|食)咗?$/.test((tokens[index - 3]?.origin ?? "") + beforePrevious))) return "sitting";
      break;
    case "碼":
      if (/^(?:大小|大|細|加大|着|著|穿|幾多|咩)$/.test(previous)
          || numeral.test(previous) && (/^[大細]$/.test(beforePrevious) || /^(?:鞋|褲|衫|裙|波鞋|著|着)$/.test(beforePrevious))
          || previous === "個" && beforePrevious === "一" && /^[大細]$/.test(tokens[index - 3]?.origin ?? "")) return "size";
      break;
    case "好嘢":
      if (/^(?:有|啲|咩|乜|件|食|呢啲|帶|買|搵到)$/.test(previous)) return "quality";
      break;
    case "好睇":
      if (/(?:戲|片|電影|動畫|劇|節目|比賽|場波|直播)[\p{Script=Han}]{0,5}$/u.test(
        tokens.slice(Math.max(0, index - 6), index).map(t => t.origin).join("")
      )) return "watchable";
      break;
    case "蝦":
      if (/^(?:食|買|隻|斤|條|蒸|煮|炒|啲|大|海|鮮|剝)$/.test(previous)) return "shrimp";
      if (/^(?:畀人|俾人|唔好|咪|成日)$/.test(previous) || person(next)) return "bully";
      break;
    case "呃":
      if (person(next) || /^(?:錢|咗|過|人)$/.test(next) || /^(?:畀人|俾人)$/.test(previous)) return "scam";
      break;
    case "炒":
      if (/^(?:畀人|俾人)$/.test(previous) && !/^(?:飯|麵|餸|菜|蛋|股票)$/.test(next)) return "fired";
      break;
    case "畀人": case "俾人":
      if (/^(?:知|知道|試|用|參考|選擇|睇|參加)$/.test(next)) return word === "畀人" ? "letPeople" : "letOthers";
      break;
    case "叫":
    case "嗌": {
      const following = tokens.slice(index + 1, index + 6).map(t => t.origin).join("");
      if (word === "叫" && /^(?:咩名|乜嘢名|乜名)/.test(following)) return "named";
      const recipient = /^(?:咗|埋)?(?:[我你佢]哋?|人哋?|大家|外賣[員仔]|司機)/.exec(following);
      if (word === "叫" && recipient && requestAction.test(following.slice(recipient[0].length))) return "request";
      if (/^(?:咗|緊|埋|定)?(?:多?[個碟杯份]|多啲|啲)?(?:外賣(?!員|仔|平台|單)|嘢食|嘢飲|[凍熱]?(?:奶茶|咖啡(?!師)|檸茶)|炒飯|叉燒飯)/.test(following)) {
        return word === "叫" ? "foodOrder" : "foodOrderAlt";
      }
      break;
    }
    case "覺": {
      // 瞓緊覺 and 瞓咗個好覺 keep the noun gaau3, even with
      // aspect or a measure word between the two halves of 瞓覺.
      const left = tokens.slice(Math.max(0, index - 5), index).map(t => t.origin).join("");
      if (!/^(得|察|悟)/.test(next) && (
        /(?:瞓|睡)(?:緊|咗|過|醒|唔到|得|完)?(?:一?個|一)?(?:好|晏|午)?$/.test(left)
        || /^(?:好瞓|瞓)/.test(next) || next === "好" && tokens[index + 2]?.origin === "瞓"
      )) return "sleep";
      break;
    }
    case "會":
      // Its reading tells it from 會 that says what will be.
      if (tokens[index].jyutping !== "wui2") break;
      return /(?:學生|同學|業主|家長|校友|宿生|股東|粉絲|歌迷|影迷|歌友|後援|居民|記者|工|商|協|教|球|宗親|福利|慈善|同鄉|互助)$/.test(previous) ? "club" : "meeting";
    case "女":
      // Several terms for people can follow the classifier too. 女 in
      // 我個女同學 modifies 同學, while 我個女 is a kinship term.
      if (/^(?:同學|同事|老師|醫生|護士|警察|警員|朋友|學生|鄰居|演員|歌手|主角|仔|生|人|性|客人|司機|老闆|選手|球員|隊友|網友|網民|網紅|觀眾|主持|主播|記者|藝人|兒|校|廁|裝|士|工|子|王|神|聲|團|隊)/.test(next)) return "female";
      if (/^(?:個|大|細|一|兩|三|幾|生|生咗)$/.test(previous) || previous === "仔") return "daughter";
      break;
    case "仔":
      if ((previous === "個" && pronouns.has(beforePrevious)) || (previous === "一" && next === "一" && tokens[index + 2]?.origin === "女")) return "son";
      break;
    case "唧":
      if (pronouns.has(next) || /^(?:佢哋|人|人哋|細路|腋下|腳板底)/.test(next)) return "tickle";
      if (/^(?:牙膏|水|醬|汁|茄汁|茄|奶油|忌廉|啲|少少|出|落|入)/.test(next)) return "squeeze";
      if (final(next) && previous && previous !== "唧") return "questionZek";
      break;
    case "神":
      if (next === "咁" && tokens[index + 2]?.origin === "早") return "early";
      if (/^(?:真係|好|咁|幾|超|勁|最|太)$/.test(previous) && (final(next) || /^(?:呀|喎|㗎|啦|嘅)$/.test(next))) return "skilled";
      break;
    case "似樣":
      if (tokens.slice(Math.max(0, index - 5), index).some(t => /^(?:父子|父女|母女|母子|兄弟|姊妹|姐妹|孖生|兩個人)$/.test(t.origin))) return "alike";
      break;
    case "得":
      if (pronouns.has(next) && tokens[index + 2]?.origin === "先" && /^(?:知|知道)$/.test(tokens[index + 3]?.origin ?? "")) return "onlyHave";
      if (next === "唔" && tokens[index + 2]?.origin === "得閒") return "free";
      if (next === "幾多" && tokens[index + 2]?.origin === "分") return "gotPoints";
      if (/^(?:返)?[零一二兩三四五六七八九十廿卅百千萬幾多\d]+(?:分|蚊|秒|個|日|張|粒|件|隻|間|人)/.test(nearbyClause(tokens, index).right)
          && !/^(?:賣|買|坐|考|做|行|用|拎|帶|攞|差|聽|放|要|抵|值|睇|瞓|食|玩)$/.test(previous)) return "onlyHave";
      if (/^(?:打|做|講|行|食|跑|煮|唱|笑|揸|寫|跳|瞓|睇|聽|學)$/.test(previous) &&
          /^(?:好|快|慢|差|靚|準|幾|咁|太|真係|唔錯|唔好|點|非常)/.test(next)) return "manner";
      break;
    case "並":
      if (/^(?:冇|唔)/.test(next)) return "emphatic";
      break;
    case "冇":
      if ((previous === "並" || pronouns.has(previous))
          && /^(?:食|飲|睇|講|做|去|買|帶|諗|見|聽|返|打|嚟|話|收到|試|識|瞓|拎|寫|話畀)$/.test(next)) return "didNot";
      break;
    case "話":
      if (/^[畀俾]$/.test(next) && /^(?:聽|知)$/.test(tokens[index + 3]?.origin ?? "")) return "tell";
      if (pronouns.has(next) && tokens[index + 2]?.origin === "知") return "tell";
      if (previous === "人" || previous === "可以" || previous === "會") return "said";
      break;
    case "掂":
      if (/^(?:搞|得|唔|好|真係|最|幾|咁|咁樣|真|仲|都|一定)$/.test(previous) || next === "唔") return "capable";
      if (/^(?:唔好|咪|唔准|唔好再|亂|唔可以|唔畀|冇人)$/.test(previous)
          || /^(?:吓|下|親|咗|過|住|到|唔到|個|部|隻|張|啲|條|件|塊|嚿|支|杯|盞|把|枝)$/.test(next)
          || pronouns.has(next) && !/^[，。！？]/.test(previous)) return "touch";
      if (final(next) || /^(?:喇|啦|呀|啊|㗎|晒|嘅|囉|未|咩)$/.test(next)) return "capable";
      break;
    case "數":
      if (/^(?:咗|緊|完|返|埋)$/.test(previous) && /^(?:過|找|還|收|欠|入)$/.test(beforePrevious)) return "moneyDue";
      if (/^(?:條|筆|過|找|還|收|欠|埋|對|計|入|尾)$/.test(previous)) return "moneyDue";
      if (/^(?:個|啲|總|人|次|連擊|分|位|做|單|雙|偶|整|負|大|細)$/.test(previous)) return "figure";
      if (/^(?:下|吓|一|兩|三|咗|緊|完|過|晒|到|嚟|得|唔|人頭|手指|拍子|錢|清楚|多次|有幾多)$/.test(next)
          || /^(?:幫手|再|逐個|慢慢|一齊|識|識唔識)$/.test(previous)) return "countUp";
      break;
    case "定":
      if (previous === "熱" && next === "身") return "ready";
      if (/^(?:勝負|輸贏)$/.test(next) && /(?:局|場|鋪|舖|球|分|招|次|戰|刀|拳|一嘢)$/.test(previous)) return "decide";
      if (/^(?:校|較)$/.test(previous) && /^(?:鬧鐘|個鐘|咗|個鬧鐘|時間)/.test(next + (tokens[index + 2]?.origin ?? ""))) return "ready";
      if (/^(?:企|坐|停|瞄|揸|拎|攞)$/.test(previous) && (final(next) || /^(啲|先|喺|呀|啦|唔好)/.test(next))) return "steady";
      if (/^(?:買|帶|拎|攞|整|準備|留|開|寫|諗|揀|搵|約|訂|預|執|放|擺)$/.test(previous)
          && /^(?:飛|票|位|時間|錢|衫|房|枱|嘢|水|地方|日子|先|個|把|件|支|啲|條|張|對|晒|咗)/.test(next)) return "ready";
      break;
    case "嚟":
      // In 佢係老師嚟㗎 the speaker identifies a person. Keep the motion
      // verb intact in 佢幾時嚟㗎 and 我朋友嚟咗.
      if (/^(?:㗎|嘅|架)$/.test(next) && (/^(?:邊個|乜嘢|咩人|乜人)$/.test(previous)
          || (/^(?:人|[大好壞男女老工病普通]+人|[香港中美英日法台灣澳門]+人|朋友|同事|同學|老師|醫生|學生|老闆|屋企人|哥哥|姐姐|阿媽|阿爸|男朋友|女朋友)$/.test(previous)
            && /(?:係|咩|乜|邊個|嘅)[^，。！？,!?]*$/.test(tokens.slice(Math.max(0, index - 6), index).map(t => t.origin).join(""))))) return "identify";
      break;
    case "要":
      if (next === "點" || next === "點樣") return "should";
      if (next === "OT") return "required";
      break;
    case "著":
    case "着": return clothingUse(tokens, index);
    case "都會":
      if (/^(大|國際|現代|香港|繁華|一個|個)$/.test(previous) || /^(區|大學|生活|中心|廣場|公園|票|圈|化)/.test(next)) return "metropolis";
      break;
    case "埋":
      if (/^(行|走|坐|靠|擺|泊|移|黐|貼|企|合|拉)$/.test(previous)) return "closer";
      if (/^(食|做|寫|飲|睇|聽|講|打|玩|收|用)$/.test(previous) && /^(先|就|呢|嗰|佢|剩低|最後|嗰啲|飯)/.test(next)) return "finish";
      if (/^(攞|拎|帶|預|買|加|計|叫|畀|送|幫|食|飲|玩|做|講|問|睇|寫|執|數|連|包|搵|撈)$/.test(previous)) return "alongside";
      if (/^(咗|喺|入|落)$/.test(next)) return "bury";
      break;
    case "生": {
      const child = tokens.slice(index + 1, index + 5).map(t => t.origin).join("");
      if (/^(?:咗|過|多)?(?:[一兩三四五幾]?[個胎])?(?:仔|女|BB|小朋友|細路|孖仔|孖女|孖胎)/.test(child)) return "birth";
      if (/^(啲|太|咁|好|仲係|半)$/.test(previous) || /^(魚|肉|蛋|蝦|牛肉|豬肉|雞肉|食)$/.test(next)) return "raw";
      break;
    }
    case "花生": {
      const {left, right} = nearbyClause(tokens, index);
      if (/^等睇戲/.test(right) || /(?:又有|有大|有新|派|等緊)$/.test(left)
          && /^(?:好食|食|睇戲|睇熱鬧)/.test(right)) return "drama";
      break;
    }
    case "睇戲": if (previous === "等" && /花生$/.test(beforePrevious)) return "spectate"; break;
    case "比": {
      if (previous === "幾" && next === "幾") return "scoreRatio";
      // Number 比 number is a score or ratio, unless a following
      // comparative predicate makes the second number the reference.
      if (numeral.test(previous) && numeral.test(next)
          && !/^(?:大|細|高|低|多|少|快|慢|好|差|早|遲|貴|平|易|難|長|短|重|輕|近|遠|更|仲|更加)/.test(tokens[index + 2]?.origin ?? "")) return "scoreRatio";
      break;
    }
    case "對": {
      if (/^(鞋|波鞋|襪|拖鞋|筷子|耳環|手套|腳|眼|手)$/.test(next)) return "pair";
      if (numeral.test(previous) && numeral.test(next)) return "versus";
      const {left, right} = nearbyClause(tokens, index, 10);
      if (/^(?:吓|下|一對|完|咗|緊|返)?(?:答案|數目|資料|名單|稿|時間表)/.test(right)) return "checkMatch";
      if (/^.{1,4}(?:敏感|過敏)/.test(right)) return "allergyTo";
      if (/^.{1,10}(?:滿(?:唔滿)?意|有興趣|冇興趣|感興趣|有信心|冇信心|有意見|好奇|有幫助|有好處|有影響|有害|有用|嚟講|來說)/.test(right)
          || (pronouns.has(next) || next === "自己" || next === "人") &&
            /^(?:好|唔好|幾好|差|咁|太|真|特別|公平|有禮貌|客氣|溫柔|嚴格|失望|認真)/.test(tokens[index + 2]?.origin ?? "")) return "toward";
      if (/^(?:邊個|邊隊|邊組|邊間)$/.test(previous) && previous === next
          || /(?:場|局|比賽|決賽|預賽|八強|四強|組|港隊|球隊|勝方|敗方)(?:係|就|由|會|要|[你我佢]哋?){0,2}$/.test(left)
            && /^(?:邊個|邊隊|邊組|港隊|冠軍|[甲乙丙丁]組|[你我佢]哋?(?:$|呀|啊|喎|啦|喇|㗎))/.test(right)) return "versus";
      break;
    }
    case "㗎": if (/^[？?]/.test(next)) return "askGaa"; break;
    case "喎":
      if (previous === "係" && beforePrevious === "唔") return "objection";
      if (final(next) && (gradable.has(previous) || previous === "幾好")) return "notice";
      break;
    case "喂":
      if (final(previous) && /^[！!]/.test(next)) return "hey";
      break;
    case "蚊":
      if (numeral.test(previous) || /^(幾多|幾|半|幾[十百千萬])$/.test(previous)
          || (/^[ \t\u3000]+$/.test(previous) && numeral.test(beforePrevious))
          || (previous.endsWith("幾") && numeral.test(previous.slice(0, -1)))) return "money";
      if (/^(隻|啲|打|捉|驅)$/.test(previous) || next === "咬") return "insect";
      break;
    case "片":
      if (/^(條|段|拍|剪|出|放|睇|上載|上傳|精華|開箱|介紹|搞笑|教學|宣傳)$/.test(previous)) return "video";
      break;
    case "平台": {
      const {left, right} = nearbyClause(tokens, index);
      if (/(?:露台|花園|天台|單位|樓盤|連(?:埋)?(?:個|一個)?(?:大|細)?)$/.test(left)
          || /^(?:種花|種菜|曬衫|晾衫|面積)/.test(right)) return "terrace";
      if (/(?:直播|社交|分享|網上|網購|影片|串流|短片|購物|遊戲|教學|網絡|轉咗|嘅官網)$/.test(left)
          || /^(?:度|上|上面)?(?:開台|開直播|直播|播放|上載|上傳|睇片|訂閱|出帖|留言|登入|註冊)/.test(right)
          || /(?:條片|套劇|節目|帳號|直播|主播|串流|網購)/.test(left)) return "serviceSite";
      break;
    }
    case "精華":
      if (/^(?:片段|片|剪輯|重溫|合集|回顧|重播)/.test(next)
          || /(?:剪|睇|播|直播|比賽|賽事|球賽|場波|入波|入球|搞笑)(?:返|吓|下|緊|咗|嘅|啲|段|條){0,2}$/.test(nearbyClause(tokens, index).left)
          && !/^(?:液|素|油|霜|水)/.test(next)) return "highlights";
      break;
    case "台": case "臺":
      if (/(?:追|訂閱|轉左?|睇|電視|電視機|廣播|直播|頻道)(?:開|緊|過|咗|邊|呢|嗰|個|嘅){0,4}$/.test(nearbyClause(tokens, index).left)
          || /^(?:播|直播|開播|停播|訂閱|收播|斷線)/.test(next)) return word === "台" ? "channel" : "channelAlt";
      break;
    case "開聲":
      if (/(?:睇片|字幕|條片|部機|手機|電視|喇叭|靜音|耳機)/.test(nearbyClause(tokens, index).left)
          || /^(?:睇片|睇戲|聽歌|睇直播|播片)/.test(nearbyClause(tokens, index).right)) return "unmute";
      break;
    case "中": {
      // 估中、估唔中 use a result complement. Keep the first tone in
      // 估中國隊會贏 or 講中文 even if the next word has been split.
      if (/^[國文間心午環學華央路東途西藥]/.test(next)) break;
      if (/^(?:直播|錄影|錄音|進行|上載|下載|連線|報名|維修|維護|處理|施工|上映|載入|更新|安裝|審核|營業)$/.test(previous)
          && (final(next) || /^(?:呀|啊|嘅|緊|喎|㗎|請|嗰|個|時|期間)$/.test(next))) return "active";
      const verb = /^(唔|得)$/.test(previous) ? beforePrevious : previous;
      if (/^(估|猜|講|答|揀)$/.test(verb)) return "right";
      if (/^(射|打|撞|抽|擊|掟|踢|扔|接連|連)$/.test(verb) || /^(咗|獎|招|彩)$/.test(next)) return "hit";
      break;
    }
    case "飛":
      if (/^(張|啲|買|撲|賣|訂|補|退|門|有冇|冇晒)$/.test(previous) || /^(賣|賣晒)$/.test(next)) return "ticket";
      break;
    case "信": if (/^(封|寄|寫|收|拆|讀|寄咗|回)$/.test(previous)) return "letter"; break;
    case "封": if (next === "信") return "envelope"; break;
    case "車":
      if (pronouns.has(next) && /^(去|返|嚟|到|過去|返去|返嚟|返屋企|返工|返學|回家|一程)/.test(tokens[index + 2]?.origin ?? "")) return "drive";
      break;
    case "相":
      if (/^(影|張|啲|睇|幅|傳|發|舊|合|拍|幫我影|相簿|曬|晒|刪|輯|靚)$/.test(previous)
          || /^(影|靚|入面|喺|傳|畀|俾|好靚)/.test(next)) return "photo";
      break;
    case "位":
      if (/^(個|搵|留|讓|霸|有冇|冇|有|坐|揀|呢個|嗰個|唔夠|吉)$/.test(previous)) return "seat";
      if (numeral.test(previous) || /^(呢|嗰|幾|邊|每|各)$/.test(previous)) return "guests";
      break;
    case "房": if (previous === "間") return "room"; break;
    case "成":
      if (/^(?:打|踢|鬥)$/.test(previous) && /^(?:平手|和局|[零一二三四五六七八九十幾\d]+比)/.test(nearbyClause(tokens, index).right)) return "endUp";
      if (/^(個|個鐘|分鐘|班|晚|日|件|年|世|晚黑|條|張|間|部|堆|隻|碗|身|地|杯|份|隊|屋|家人|場|局)$/.test(next)) return "whole";
      break;
    case "點知":
      if (pronouns.has(previous) || /^(㗎|呀|啊|呢|嘅)$/.test(next)) return "askHow";
      return "surpriseBut";
    case "個鐘": if ((numeral.test(previous) && previous !== "一") || previous === "幾") return "hours"; break;
    case "約": if (numeral.test(next) || /^(半|幾|數|十幾)$/.test(next)) return "about"; break;
    case "局": if (numeral.test(previous) || /^(呢|嗰|上|下|幾|每|開|尾|成|全|今)$/.test(previous)) return "round"; break;
    case "嘟": if (/^(?:卡|八達通|手機|一?(?:下|吓)|緊|咗|極|完|唔|得|過|錢|車飛|QR)/.test(next) || /^(?:未|再|唔|去|要|記得|幫我|排隊)$/.test(previous)) return "tapCard"; break;
    case "影": if (/^(張|啲|相|片|條|段|低|咗|緊|過|吓|下|到|畀|俾|完|個|晒|呢|嗰|我|你|佢)/.test(next)) return "takePhoto"; break;
    case "副": if (/^(?:偈|眼鏡|太陽眼鏡|牌|啤牌|撲克牌|紙牌|麻雀|麻將|棋|耳筒|耳機|手套|對聯)$/.test(next)) return "setCounter"; break;
    case "搭":
      // 八點搭三 is 8:15. 八點搭三號巴士 means taking bus 3 at eight.
      if (previous === "點" && (next === "幾" || /^(?:[一二三四五六七八九十]|十一|[1-9]|1[01])$/.test(next))
          && !/^(?:號|架|班|個|次|點)/.test(tokens[index + 2]?.origin ?? "")) return "clockHand";
      if (transport.test(next) || next === "機" || next === "幾" || numeral.test(next) || next === "幾多號") return "ride";
      break;
    case "咩話": if (previous === "講") return "language"; break;
    case "退": {
      // Both verbs in 退唔退訂金 are asking about a refund.
      const start = next === "唔" && tokens[index + 2]?.origin === "退" ? index + 3 : index + 1;
      const right = tokens.slice(start, start + 3).map(t => t.origin).join("");
      if (/^(?:返|番|咗|緊)?(?:出|後|落|入|開|嚟|去)/.test(right)) return "retreat";
      if (/^(?:返|咗|緊|番|唔到)?(?:錢|款|訂金|按金|差價)/.test(right)) return "refund";
      if (/^(?:返|咗|緊|番)?(?:貨|票)/.test(right)) return "returnItem";
      break;
    }
    case "返":
      if (/^(?:早更|夜更|日更|夜班|早班|中更|通宵更)$/.test(next)) return "workShift";
      if (previous === "退") return "back";
      if (previous === "好" && /^(?:未|啲|晒|咗|喇|啦|呀|啊)$/.test(next)) return "resume";
      if (/^(攞|拎|買|借|查|搵|聽|睇|開|換|還|着|著|食|打|記|播|追|做|平|變|講|氹|呵)$/.test(previous)) return "resume";
      if (!/^(往|折|來|重)$/.test(previous)) return "goBack";
      break;
    case "聲":
      if (previous === "把" || /^(沙|靚|好聽)$/.test(next)) return "voice";
      if (/^(啲|咩|大|細|嘅|一|幾|出|冇|有|聽到|嗰|啪|砰)$/.test(previous) || final(next)) return "sound";
      break;
    case "上":
    case "落": {
      if (word === "上" && next === "一" && tokens[index + 2]?.origin === "層") return "goUp";
      if (word === "上" && (periodWord.test(next === "個" ? tokens[index + 2]?.origin ?? "" : next)
          || /^(?:個月|個星期|次|年|輪|局|場)$/.test(next)
          || next === "一" && /^(?:次|場|局|輪|集|話|代|任|期|晚|年)$/.test(tokens[index + 2]?.origin ?? ""))) return "previous";
      const destination = /^(錯|咗|緊|完|過|架|部|班|返|唔到)$/.test(next) ? tokens[index + 2]?.origin ?? "" : next;
      if (word === "上" && /^(?:堂|課|課堂)$/.test(destination)) return "attend";
      if (word === "上" && /^(?:網|網頁|網站)$/.test(destination)) return "online";
      if (transport.test(destination) || (word === "落" && destination === "站")) return word === "上" ? "board" : "getOff";
      if (word === "上" && /^(台|嚟|樓|山|樓梯|去|岸|床|天台)$/.test(destination)) return "goUp";
      break;
    }
    case "道": if (/^(門|牆|題目|題|菜|光)$/.test(next)) return "classifier"; break;
    case "先": {
      if (/^(?:明年|出年|明晚|明早|明日|明天|聽日|聽晚|聽朝|聽朝早|後日|下星期|下個月)$/.test(previous)
          && !final(next)) return "onlyThen";
      if (next === "知" || next === "知道") {
        if (pronouns.has(previous) && /^(?:得|只有|淨係|得返)$/.test(beforePrevious)) return "onlyWho";
        if (previous && !final(previous)) return "onlyThen";
      }
      if (next === "好" || next === "再") return "onlyThen";
      // 我先走 (I'll go first) vs 食埋呢碗麵先走 (finish this bowl, then go).
      if (!potentialVerbs.has(next) && !/^(?:過嚟|返去|返嚟|食飯|算|算啦)$/.test(next)) break;
      if (/^(?:一陣|陣|陣間|一陣間|到時|聽日|聽朝|今晚|之後|完|齊人)$/.test(previous)) return "onlyThen";
      const lead = tokens.slice(Math.max(0, index - 6), index).map(t => t.origin).join("");
      if (/(?:食|飲|做|寫|睇|聽|講|玩|打|用|收|等|行|買|讀|執|沖|放)(?:完|埋)[\p{Script=Han}]{0,4}$/u.test(lead)) return "onlyThen";
      break;
    }
    case "咁":
      if (previous === "就" && !gradable.has(next) && tokens[index + 1]?.part !== "a") return "likeThis";
      break;
    case "切":
      if (/^(得|唔)$/.test(previous) && /^(嚟|趕|做|寫|食|走|睇|交|煮|避|還|收|反應|等|講|聽|讀|買|執|影)$/.test(beforePrevious)) return "inTime";
      break;
    case "鋪":
    case "舖":
      if (word === "鋪") {
        if (/^(?:路|地板|地氈|床|枱布|毛巾|紙|平|好|滿|開|咗|緊|喺|上|石|磚)/.test(next)) return "spread";
        if (/^(?:間|開|執|租|閂|睇|旺|分|總|舊|新|嘅)$/.test(previous)
            || /^(?:租|位|主|面|客|員)$/.test(next)) return "storefront";
      }
      if ((numeral.test(previous) || /^(?:呢|嗰|上|下|每|今|幾)$/.test(previous))
          && (/^(?:贏|輸|我|你|佢|再|打|玩|估|開局|都|就|真係|要|打完|過|定輸贏|定勝負)/.test(next)
            || /(?:贏|輸|打|玩)(?:咗|完|多|晒)?[一二兩三四五六七八九十幾\d]+$/.test(nearbyClause(tokens, index).left))) return word === "舖" ? "gameAlt" : "game";
      break;
    case "泊": if (transport.test(previous) || transport.test(next) || /^(喺|位|咗)$/.test(next)
      || next === "好" && transport.test(tokens[index + 2]?.origin ?? "")) return "park"; break;
    case "架":
      // 我架車, 買咗架新嘅 and 呢架 count one. 個架 is a rack.
      if (next && /^[\p{Script=Han}A-Za-z]/u.test(next) && !/^(?:個|嘅)$|(?:層|貨|書|衫|麵包|花|鞋|擔|酒|碗|腳|支|鐵|木|眼鏡|報紙|雜誌|行李|晾|置物|展示)$/.test(previous) || /^(?:呢|嗰|邊|幾|每|第?[一二兩三四五六七八九十百]+)$/.test(previous)) return "vehicle";
      break;
    case "班": if (transport.test(next) || next === "機") return "service"; break;
    case "部": if (devices.test(next) || /^(戲|電影|小說|作品)$/.test(next)) return "device"; break;
    case "機":
      if (previous === "咗" && /^(?:打)?爆$/.test(beforePrevious)) return "videoGame";
      if (/^(?:搭|班|趕|轉|登|落|上|尾班|頭班)$/.test(previous)
          || /^(?:點|點半)$/.test(previous) && (numeral.test(beforePrevious) || beforePrevious === "幾")) return "flight";
      if (/^(部|開|熄|關|閂|整|換|買|叉|充|試|打)$/.test(previous)) return "machine";
      break;
    case "份": if (/^(工|報告|文件|早餐|午餐|晚餐|三文治|多士|禮物|功課|報紙|合約|表格|炒粉|炒麵|炒飯|炒蛋|試卷|卷|套餐|小食|薯條|煎釀三寶)$/.test(next)) return "portion"; break;
    case "打":
      if (/^(?:咗|過|緊|返|多)?(?:[一兩三四五六七八九十幾\d]+(?:次|個))?(?:電話|[畀俾][我你佢]|都?唔通)/.test(nearbyClause(tokens, index, 8).right)) return "phoneCall";
      if (/^(?:倉頡|速成|中文|英文|日文|字母|[呢嗰邊一兩幾]?個字)/.test(nearbyClause(tokens, index).right)) return "typeText";
      if (/^(?:緊|咗|完|埋|過)?(?:成(?:平手|和局|[零一二三四五六七八九十幾\d]+比)|(?:總|半|準)?決賽|八強賽|分組賽|淘汰賽|加時賽|預賽|三局兩勝|五局三勝|勝者組|敗者組)/.test(nearbyClause(tokens, index).right)) return "sport";
      if (/^(?:咗|緊|完|過)?(?:[一兩三四五六七八九十幾]?個大?)?(?:乞嗤|乞嚏|噴嚏|冷震|冷顫|喊露|喊路|呵欠|思噎)/.test(nearbyClause(tokens, index).right)) return "bodilyAction";
      if (next === "得" && /^(?:好|快|慢|差|靚|準|幾|咁|太|真係|唔錯|唔好|點|非常|贏)/.test(tokens[index + 2]?.origin ?? "")) return "sport";
      if (/^(?:埋|緊|多|完|咗)$/.test(next) && /^(?:最後)?(?:第?[呢嗰一兩三四五六七八九十幾])?(?:局|場(?!仗|交|官司))/.test(tokens.slice(index + 2, index + 5).map(t => t.origin).join(""))) return "sport";
      if (/^(波|機|牌|遊戲|麻雀|麻將|籃球|羽毛球|網球|乒乓波)$/.test(next === "緊" || next === "開" ? tokens[index + 2]?.origin ?? "" : next)) return "sport";
      break;
    case "段":
      if (/^(片|影片|短片|時間|路|錄音|對話|文字)$/.test(next)) return "segment";
      break;
    case "畀":
    case "俾": {
      // 畀我啲時間 "give me time", 畀我試 "let me try", 畀佢呃咗 "was tricked by them".
      const action = tokens[index + 2]?.origin ?? "";
      const after = tokens[index + 3]?.origin ?? "";
      if ((previous === "話" || previous === "講") && /^(聽|知)$/.test(action)) {
        return word === "畀" ? "recipient" : "recipientAlt";
      }
      const animal = /^(蚊|狗|貓|蛇|蟲)$/.test(next) && action === "咬"
        || (next === "隻" && /^(蚊|狗|貓|蟲)$/.test(action) && after === "咬");
      const press = /^(?:狗仔|狗仔隊|記者)$/.test(next)
        && /^(?:偷拍|影到|拍到|跟蹤|追訪|拍低|影低|跟住)/.test(action + after);
      if (animal || press || (person(next) && (/^(鬧|呃|捉|搶|殺|咬|偷|蝦|罰|昆|發現|攞走|拎走|偷走)$/.test(action)
          || /^(打|踢|撞|推|趕|整|笑|炒)$/.test(action) && /^(咗|親|走|死|爛|傷)$/.test(after)))) {
        return word === "畀" ? "passive" : "passiveAlt";
      }
      if (person(next) && (final(previous) || person(previous) || /^(可唔可以|可以|想|不如|唔好)$/.test(previous))
          && /^(試|睇|聽|講|諗|玩|問|揀|用|休息|入|走|去)(下|吓)?$/.test(action)) return word === "畀" ? "allow" : "allowAlt";
      break;
    }
    case "過":
      if (previous === "唔" && /^(?:買|試)$/.test(beforePrevious)
          && (final(next) || /^(?:㗎|呀|啊|喎|啦|嘅)$/.test(next))) return "worth";
      if (/^(?:咗|緊|完|返|埋)$/.test(next) && tokens[index + 2]?.origin === "數") return "remit";
      if (previous === "轉數快" && person(next)) return "than";
      if (previous === "再試" || (beforePrevious === "再" && experience.has(previous))) return "again";
      if (experience.has(previous) || previous === "跳" && /^(?:舞|繩|芭蕾)/.test(next)) return "before";
      if (compare.has(previous) && (pronouns.has(next) || /^(呢|嗰|以前|上次|之前|另一|上個|上年|舊年)/.test(next))) return "than";
      if (/^(馬路|橋|海|河|關)$/.test(next)) return "cross";
      if (/重新/.test(nearbyClause(tokens, index).left)) return "again";
      // 好耐冇見過佢: any verb in front.
      if (/^v/.test(tokens[index - 1]?.part ?? "") && !/^(?:行|走|飛|跑|跳|游|渡|越|跨|經|轉|交|俾|畀)$/.test(previous)
          || /(?:見|食|去|玩|睇|聽|試|講|用|諗|做|買|飲|搭|住|學|讀|寫|影|收|送|傾|問|答|嚟|著|着|戴|搵|病|喊|笑|鬧|呃|贏|輸|拍|養|煮|整|瞓|教|愛|結婚|離婚)$/.test(previous)) return "before";
      break;
    case "甲": if (/^(爆|裝|盔|護|穿)$/.test(previous)) return "armour"; break;
    case "爆": case "打爆":
      if (next === "咗" && tokens[index + 2]?.origin === "機") return word === "打爆" ? "beatGame" : "gameFinish";
      if (word === "爆" && next === "甲") return "break";
      break;
    case "拾": if (numeral.test(previous) || numeral.test(next)) return "ten"; break;
    case "啊":
      if (!previous || /^[。！？!?]$/.test(previous)) {
        if (/^[?？]/.test(next)) return "puzzled";
        if (/^[!！]/.test(next)) return "exclaim";
        if (/^[，,]/.test(next)) return "surprise";
      }
      if (/^[!！]/.test(next)) return "emphasis";
      break;
    case "啦":
      if (previous === "好" && final(beforePrevious) && final(next)) return "then";
      if (beforePrevious === "一齊" || (beforePrevious === "我哋" && previous === "走")) return "suggest";
      if ((beforePrevious === "快" && previous === "啲") || previous === "快啲") return "urge";
      if (previous === "咗") return "change";
      break;
    case "呢":
      if (previous === "咗" && beforePrevious === "升" && levelEnd(next)) return "level";
      if (/^[個度邊啲樣件隻張位本種間部場次幾日排一兩三班條粒首套段架步支枝對鋪舖局碗杯碟樽頓幅把塊份封盞]/.test(next)) return "this";
      if (previous && final(next)) {
        if (pronouns.has(previous) && (!next || /^[?？]/.test(next))) return "question";
        return /^[?？]/.test(next) ? "wonder" : "topic";
      }
      break;
    case "正":
      if (/^(好|咁|幾|超|勁|最|真係|非常|好鬼)$/.test(previous)) return "praise";
      if (/^(喺|準備|努力|做|講|睇|打|等|進行)/.test(next)) return "ongoing";
      break;
    case "好":
      if (final(previous) && /^(?:啦|呀|啊)$/.test(next) && final(tokens[index + 2]?.origin ?? "")) return "agree";
      if (next === "唔" && gradable.has(tokens[index + 2]?.origin ?? "")
          && !/^好/.test(tokens[index + 2]?.origin ?? "")) return "very";
      if (gradable.has(next) || tokens[index + 1]?.part === "a") return "very";
      // 好苦, 好塞車. 好人 and 好嘢 are good, and so is the 好 that ends 執好.
      if (/^\p{Script=Han}/u.test(next) && !/^(?:嘅|啲|人|嘢|唔|咗|晒|返|過|未|先|呀|啊|啦|喇|喎|囉|嘞|㗎|吖|咩|嗎|嘛|之|事|運|日子|朋友|消息|地方|主意|方法|結果|天氣|老師|學生|心|嗎|冇|就|都|至)/.test(next)
          && !/(?:做|執|搞|整|煲|寫|食|著|着|瞓|坐|預備|準備|企|收|鎖|閂|綁|補|修|學|練|諗|計|打|包|擺|放|教|湊|照顧|保護|幾|最|更|仲|咁|太|唔|話|講|變|係咪)$/.test(previous)) return "very";
      break;
    case "低":
      // 坐低 goes down. 人工低 is low.
      if (!/^(?:坐|放|瞓|寫|留|跌|企|踎|擺|放|撳|抄|記|擠|掉|除|踩|打|倒|抌|趴|伏|睇|講|執|收|丟|剩|扔|壓|降|調|推|仆|捽)$/.test(previous)) return "low";
      break;
    case "識":
      if (pronouns.has(next) || /^(?:人|咗|佢哋|邊個|好多人)/.test(next)) return "knowPerson";
      break;
    case "晒": if (previous === "唔該" || previous === "多謝") return "thanks"; break;
    case "算": if (next === "啦") return "letGo"; break;
    case "等": if (pronouns.has(next) && (!previous || /^[\p{P}]$/u.test(previous))) return "let"; break;
    case "使": if (previous === "唔" || previous === "冇" || next === "唔") return "need"; break;
    case "下":
    case "吓":
      if (previous === beforePrevious && (tentative.has(previous) || potentialVerbs.has(previous))) {
        return word === "下" ? "during" : "duringHa";
      }
      if (word === "下" && /^(一|星期|禮拜|次|個月|場|個星期|年|輪|局)/.test(next)) return "next";
      if (word === "下" && next === "個" && (previous === "等" ||
          periodWord.test(tokens[index + 2]?.origin ?? "") ||
          /^(站|路口|出口)$/.test(tokens[index + 2]?.origin ?? ""))) return "next";
      if (tentative.has(previous) || /^(?:measure|measuring)$/.test(measurementUse(tokens, index - 1) ?? "")) {
        return word === "下" ? "briefly" : "brieflyHa";
      }
      break;
    case "泡":
      if (/^(?:個|啲|起|好多|咁多|大|細|吹|有|冇)$/.test(previous) && !/^(?:溫泉|溫|杯|茶|麵|奶|腳|水|咖啡|澡|湯)/.test(next)) return "bubble";
      if (!final(next) || !final(previous)) return "steep";
      break;
    case "到":
    case "做到": {
      const {left, right} = nearbyClause(tokens, index, 6, 6);
      const doing = word === "做到";
      const use = cantoneseReach(doing ? left + "做" : left, right, tokens[index + 1]);
      if (!doing) return use === "not" ? undefined : use;
      return use === "until" ? "workTo" : use === "extent" ? "workSo" : "manage";
    }
    case "住":
      if (previous === "mon" || previous === "勾") return "hold";
      if (previous === "食" && next === "花生") return "hold";
      if (previous === "記得" || previous === "唔" && beforePrevious === "記") return "hold";
      if ((beforePrevious === "唔好" || beforePrevious === "咪") && (final(next) || /^(先|呀|啊|喎|啦|喇|等|好唔好)/.test(next))) return "yet";
      if (/^(攞|聽|睇|望|對|帶|等|拎|跟|揸|記|捉|按|撳|擋|阻|睇實|寫|認|笑|抱|企|坐|著|着|戴|開|閂)$/.test(previous)) return "hold";
      break;
    case "咪": {
      if (/^(開|關|閂|熄|插|拔|換)$/.test(beforePrevious) && previous === "咗") return "mic";
      if (/^(個|支|枝)$/.test(beforePrevious) && /^(新|舊|無線|有線)$/.test(previous)) return "mic";
      if (/^(個|支|枝|開|閂|熄|試|插|拔|換|用)$/.test(previous)) return "mic";
      // 有咩咪講囉 invites someone to speak. 咪講啦 asks them to stop.
      // Don't let a later 囉 in a separate clause reverse a prohibition.
      const right = tokens.slice(index + 1, index + 9).map(t => t.origin).join("").split(/\p{P}/u)[0];
      if (/^(?:咁|噉|最多|有咩|有乜|得閒)$/.test(previous) || /^(?:係|又係|即係)/.test(right)
          || /^(?:講|話|做|睇|食|畀|去|買)(?:咗|過|緊)/.test(right)
          || /[囉囖咯]/.test(right)) return "obvious";
      if ((final(previous) || /^(?:你|你哋|大家|就)$/.test(previous))
          && (/^(?:再|玩|講|話|咁|噉|嘈|搞|走|郁|理|唧|擳|秒退|去|搶|開|熄|嘥|追|吹|扮|逼|鬧|覆|屈人|一味|唔認)/.test(right)
            || /^一(?:入嚟|入去|開波|開始)就秒退/.test(right))) return "forbid";
      break;
    }
    case "未": if (final(next) || /^(呀|啊|呢|啫)$/.test(next)) return "doneYet"; break;
    case "將": if (pronouns.has(next) || /^[呢嗰啲個件隻部條]/.test(next)) return "object"; break;
    case "啲":
      if (/^(快|慢|早|遲|多|少|大|細|近|遠|平|好|靚|清楚)$/.test(previous)
          || previous === "返" && beforePrevious === "好") return "more";
      break;
    case "有啲": if (/^(人|嘢|朋友|同學|觀眾|問題|時間|錢|地方|事)$/.test(next)) return "some"; break;
    case "咩": if (final(next) && /^(係|唔係|得|咗|㗎|嘅|真係|會|好|可以)$/.test(previous)) return "really"; break;
    case "嘅":
      if (pronouns.has(previous) || previous === "自己") return "possess";
      if (final(next) && /^(真|冇事|得|可以|一定)$/.test(previous) && !/^[？?]/.test(next)) return "assert";
      if (tokens[index + 1]?.part === "n" || /^(嘢|人|事|時候|地方|朋友|問題|機會|時間)$/.test(next)) {
        if (tokens[index - 1]?.part === "a" || gradable.has(previous) || /^(好|新|咁|噉|一樣|同樣)$/.test(previous)) return "modifier";
        if (tokens[index - 1]?.part === "n" && !/^(咁|噉)$/.test(previous)) return "possess";
        if (tokens[index - 1]?.part === "v" || /^(咗|緊|過|做|講|睇到|搵到|聽到)$/.test(previous)) return "relative";
      }
      if (next === "嘢" && previous) return "relative";
      break;
    case "格":
      if (/^(?:血|電|能量|信號|訊號|魔力|耐力|護盾)$/.test(next)) return "barUnit";
      break;
    case "血":
      if (/^(?:格|補|回|扣|滿|殘|扣咗|補滿|回滿)$/.test(previous)
          || previous === "點" && numeral.test(beforePrevious)
          || previous === "一點" && /(?:得返|淨返|剩返|加|扣|跌咗|扣咗|補咗|冇咗)一點$/.test(nearbyClause(tokens,index).left)) return "health";
      break;
    case "一點": case "點": {
      const single = word === "一點";
      if (!single && !numeral.test(previous) && previous !== "幾") break;
      const {left, right} = nearbyClause(tokens, index);
      if (single && /^(?:血|傷害)/.test(right) && (/(?:流|滴|嘔|見|沾|有)(?:咗|到|咁)?$/.test(left) || right.includes("都冇"))) break;
      if (/^(?:血|生命值|傷害|攻擊力|防禦力|經驗值|魔力|體力|技能點|護甲|護盾)/.test(right)
          || /(?:生命值|傷害值|血量|扣血|護甲|防禦力|攻擊力|技能點|護盾)(?:得返|剩返|淨返|加|加咗|加多|扣|扣咗|有|冇咗|跌咗)?[一二兩三四五六七八九十百千萬\d]*$/.test(left)) {
        return single ? "onePoint" : "statPoint";
      }
      if (!single) return "time";
      break;
    }
    case "度": case "量": return measurementUse(tokens, index);
    case "唔該": if (/^(你|幫|借|畀|俾|等|讓|開|唔好|話|講)/.test(next)) return "ask"; break;
  }
}

export function cantoneseVariant(word: string, usage?: string): {hint: string; reading?: string} | undefined {
  if (usage === "surname" || usage === "title") {
    const hint = cantoneseHints.get(word + ":" + usage);
    if (!hint) return;
    if (word === "區") return {hint, reading: "au1"};
    if (word === "曾") return {hint, reading: "zang1"};
    if (word === "李") return {hint, reading: "lei5"};
    return {hint};
  }
  if (typeof usage === "string" && usage.startsWith("echo:")) {
    const surface = usage.slice(5);
    const phrase = questionEcho(word, surface.slice(2));
    if (phrase?.surface === surface) return {hint: phrase.hint, reading: phrase.reading.split(" ")[0]};
    return;
  }
  if (!usage || !Object.hasOwn(variants, usage)) return;
  const variant = variants[usage as keyof typeof variants];
  return variant.word === word ? variant : undefined;
}

// Lookups by spelling have no cursor position. If two occurrences need
// different senses, retain the pack order and let the user choose.
export function lineUsage(tokens: readonly {origin: string; basicForm?: string; part?: string; userDictionaryId?: string; userDictionarySource?: string;
  userDictionaryMeaning?: string; contextMeaning?: string; aiRetokenized?: boolean}[] | undefined, word: string) {
  if (!tokens || !word || word.length > 3) return;
  let found: Variant | undefined;
  for (const [i, token] of tokens.entries()) {
    if ((token.basicForm || token.origin) !== word) continue;
    if (token.userDictionaryId || token.userDictionarySource || token.userDictionaryMeaning !== undefined ||
        token.contextMeaning !== undefined || token.aiRetokenized) return;
    const usage = cantoneseUsage(tokens, i);
    if (!usage || (found && found !== usage)) return;
    found = usage;
  }
  return found;
}

// Identify the relevant CantoDict entry by its sense rather than an ID
// which may change when the learner installs a newer language pack.
const usageSenses: Partial<Record<Variant, RegExp>> = {
  meeting: /meeting|conference/i, club: /club|society/i,
  clutchRound: /closing stage of a round|clutch round/i,
  chessEndgame: /chess|endgame/i,
  aftermath: /aftermath/i,
  takePart: /get into the game|join in|enter the field|take part/i,
  accuseUnfairly: /falsely accuse|frame someone|pin the blame/i,
  extort: /extort/i,
  gamepad: /gamepad|game controller/i, handbrake: /hand ?brake|parking brake/i,
  reviewClip: /earlier moment|revisit|review footage|replay a clip/i, inflate: /pump up|inflate/i,
  takeDig: /to snipe|sly verbal/i, cashIn: /take advantage|undeserved benefit/i,
  pumpWater: /(?:draw|pump).*water/i, waterPump: /^pump$/i, frame: /to frame|wrongly blame/i,
  pressure: /to force someone/i, model: /^type\b|^style\b/i, matched: /^well-matched/i,
  pickFood: /chopsticks/i, getThrough: /through|connected/i, figureOut: /to understand/i,
  quickInput: /quick input|simplified cangjie|input method/i, cangjieInput: /input method/i,
  accelerated: /crash course|accelerated|fast-track/i, typeText: /to type\b/i, phoneCall: /phone call|to (?:call|phone|dial)\b/i,
  filmCounter: /(?:measure word|classifier).*(?:film|movie|play)/i, inVain: /in vain|for nothing/i,
  paparazzi: /paparazzi/i, puppy: /puppy/i, shortOf: /fall short|to lack/i,
  shortBy: /lacking|short of/i, almost: /lacking|almost/i, owe: /to owe/i, competeFor: /to compete|fight for/i,
  itching: /itchy/i, scratchMark: /mark or trace/i, urgeToEat: /desire to eat/i, urgeToTalk: /talkative/i,
  foam: /bubble|foam/i, blister: /blister/i,
  swimRing: /swim ring/i, skinBlister: /^blister\b/i, caughtOn: /snag/i,
  suddenlyRemember: /remember|recall|dawn on/i,
  failed: /to fail|flop/i, friedNoodles: /fried (?:rice|sha hor fun)/i,
  rawVideo: /untranslated/i, subbedVideo: /subtitled|translated video|fansub/i,
  batch: /container of cakes/i, roundItem: /small round object/i,
  lid: /^lid\b/i, cover: /^to cover\b/i,
  forSure: /certainly/i, portion: /^a counter for a portion/i,
  tasteFood: /enter (?:into )?the mouth/i, importGoods: /\bimport\b/i,
  exportGoods: /\bexport\b/i, speakOut: /to speak|to utter/i,
  thrilling: /thrill|exciting/i, irritant: /irritat/i, takeOver: /take over/i,
  hideAway: /to hide/i, taunt: /to humiliate|provoke/i, snarky: /to humiliate|provoke/i,
  bunch: /bunch|cluster|hand of bananas/i,
  previous: /previous|preceding|last week/i, next: /^next in time/i,
  toward: /\b(?:towards?|regarding|with respect to|directed at|in relation to)\b/i,
  allergyTo: /\b(?:towards?|regarding|with respect to|directed at|in relation to)\b/i,
  versus: /to compete against|versus/i, checkMatch: /to check|proofread/i,
  scoreRatio: /ratio/i, decide: /determine|decide/i, endUp: /result|turn into/i,
  fixture: /classifier for .*event/i,
  prize: /grand prize|top prize|major award/i, straight: /straight games|straight sets|in a row/i,
  ranking: /position|ranking|placing/i, people: /classifier for people/i,
  drawLots: /draw|raffle/i, cluster: /bunch|cluster/i,
  vacant: /^empty\b/i, mixing: /to mix and stir/i, earnLiving: /to make a living/i,
  scoopOut: /to scoop up/i,
  measure: /^to measure/i, measuring: /^to measure/i, amount: /quantity|amount/i,
  degrees: /degrees? of/i, degreeUnit: /degrees? of/i,
  pen: /^pen\b|writing instrument/i, brushStroke: /stroke/i, sum: /sum|money/i, angle: /angle/i,
  surname: /surname|family name/i,
  title: /title|honorific|Mr\.|Mrs\.|Ms\.|form of address/i,
  spouse: /husband/i, plum: /plum/i,
  flightTransfer: /switch flights|change planes|transfer.*flight/i, betterTurn: /turning point|turn for the better/i,
  turnHead: /turn .*head/i, tripCount: /^round\b/i, goalie: /goalkeeper|goalie/i,
  underground: /underground|subterranean/i, groundFloor: /ground floor/i,
  serviceSite: /platform \(in an abstract sense\)|collaboration space/i,
  terrace: /terrace|flat roof/i,
  highlights: /best part/i,
  habitual: /postverbal aspect marker.*habit/i,
  primaryTwo: /primary (?:two|2)|second year of primary/i,
  primaryThree: /primary (?:three|3)|(?:3rd|third) year of primary/i,
  promote: /rise|promote|move up/i, rise: /rise|go up|increase/i, inGrade: /study|attend/i,
  score: /mark|point|score/i, divide: /to (?:divide|split|share)/i, tellApart: /distinguish|tell .*apart/i,
  deduct: /deduct|subtract/i, examItem: /question|problem/i,
  obvious: /utterance-final|^then$/i,
  storefront: /^shop\b/i, spread: /to spread|to pave/i,
  afford: /verbal suffix/i, sniff: /to sniff/i, oddity: /strange|unusual/i, blame: /to blame/i,
  adjust: /^to (?:adjust|set)\b/i, school: /^school\b/i,
  soak: /^to (?:soak|immerse)\b/i, whiffAlt: /whiff/i,
  scent: /smell|odour|aroma/i, taste: /^taste|flavour/i, dishes: /dishes and courses/i,
  instantKO: /to defeat your enemy|to finish something in no time/i,
  bargain: /cheap|inexpensive|worthwhile/i, deserve: /to deserve an outcome/i, withstand: /to resist|to withstand/i,
  rate: /^rate|ratio/i, chat: /conversation/i, motor: /engine in vehicles/i,
  feign: /^to pretend/i,
  pickUp: /^to pick up/i, tidy: /^to tidy/i,
  kind: /^kind|species/i, greens: /^vegetable|greens/i, course: /course|dish/i, cuisine: /cuisine/i,
  rideOn: /travel by|travel on/i,
  playMusic: /to play a string/i, bounce: /to (?:bounce|rebound)/i, kickedOut: /to (?:reject|bounce)/i,
  ammo: /bullet|ammunition/i, crowdedAlt: /crowded|congested/i, forceAlt: /to force|to compel/i,
  supporter: /^fans$|fans; supporters/i, noodles: /cellophane noodles/i, fruitPit: /fruit stone|seeds inside fruits/i,
  powerBank: /power bank|external chargers|portable batteries/i, drainage: /urine drainage/i,
  charge: /to (?:re)?charge/i, fork: /cutleries\) fork/i, fanWork: /dōjin/i,
  eachTime: /whenever|happening every time/i, injury: /to denote a negative impact/i,
  painting: /^picture\b/i, draw: /^to draw\b/i,
  shot: /measure word for gunshots/i, gun: /^gun$|firearm/i,
  repeated: /no matter how (?:much|many)/i, noShow: /fail to turn up/i,
  quickWit: /quick-witted|respond fast/i,
  recall: /^to remember\b/i, jot: /^to record\b/i, omit: /leave out/i,
  coax: /^to (?:cheer up|cajole)/i, pool: /^(?:pool|trap)\b/i, comfort: /^to comfort\b/i,
  size: /^size of clothing/i, quality: /^good stuff/i,
  shrimp: /^(?:shrimp|prawn)/i, bully: /^to bully/i, scam: /cheat or deceive/i, receive: /to have received/i,
  holiday: /^(?:holiday|leave)/i, falsehood: /^(?:false|counterfeit)/i, quite: /^quite/i, several: /^several/i,
  touch: /^to touch\b/i, capable: /all right|competent/i,
  countUp: /^to count\b/i, figure: /^number\b/i, moneyDue: /amount of money|debt/i,
  sleep: /\b(sleep|nap)\b/i,
  daughter: /^daughter\b/i, female: /\bfemale$/i, son: /^son\b/i,
  questionZek: /persuasive tone|intensify a query/i, alike: /likeness|resemblance/i,
  money: /^dollar\b/i, insect: /^mosquito\b/i, before: /past experience/i, again: /over again/i,
  than: /^than\b/i, cross: /^to cross\b/i, very: /adjective marker/i, agree: /^sure\b/i,
  possess: /possession/i, relative: /modifying clause/i, modifier: /modifying clause/i, assert: /express confidence/i,
  mic: /^mic\b/i, forbid: /^don't\b/i, result: /after verbs as complements/i,
  praise: /^good\b/i, really: /yes-no questions/i, briefly: /tentatively/i,
  this: /^this\b/i, hey: /^hey\b/i, notice: /realization/i,
  ticket: /^ticket\b/i, letter: /^letter\b/i, drive: /^to give a ride\b/i,
  seat: /^seat\b/i, guests: /measure word for people/i, photo: /photograph|photo\b/i,
  about: /^approximately\b/i, round: /quantifier of games/i, takePhoto: /photo or video/i, tapCard: /Octopus/,
  clockHand: /minute hand/i, flight: /(?:plane|aircraft|flight)/i,
  ride: /public transport/i, askHow: /how could one know/i, surpriseBut: /unexpectedly/i,
  goBack: /^to return\b/i, resume: /resumption/i, board: /^to board\b/i,
  getOff: /^to get off\b/i, goUp: /^to go up\b/i, attend: /^to attend class/i,
  birth: /give birth|bear a child/i, raw: /^raw\b/i, wear: /^to wear\b/i, asleep: /aim of an action/i, ignite: /to be ignited/i,
  extent: /to the extent/i, bury: /^to bury\b/i,
  vehicle: /^for vehicles/i, service: /measure word for departures/i,
  park: /^to park\b/i, sport: /^to play\b/i, device: /measure word for|classifier for/i,
  hit: /^(?:to )?hit (?:a |the )?target\b/i, right: /(?:guess|answer) correctly/i
};

export function matchesCantoneseUsage(word: string, usage: string | undefined, senses: string[]) {
  if (!cantoneseVariant(word, usage)) return false;
  const pattern = usageSenses[usage as Variant];
  return !!pattern && senses.some(sense => pattern.test(sense));
}
