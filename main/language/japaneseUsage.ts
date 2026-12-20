import {isHiragana} from "./wanakana";
import {afterMonth} from "./japaneseNumbers";

type JapaneseToken = {
  origin: string;
  basicForm?: string;
  hiragana?: string;
  pos?: string;
};

// Recover a lemma's reading only when the written kanji stem is identical and
// the surface okurigana account for the entire change. Irregular 来る changes
// its stem reading (来た → きた), so it cannot use this shortcut.
export function japaneseBaseReading(token: JapaneseToken, term: string) {
  const {origin, hiragana, pos} = token;
  if (!hiragana || !origin || !isHiragana(hiragana) || !/\p{Script=Han}/u.test(term)) return;
  if (term === origin) return hiragana;
  if (term !== token.basicForm || !/^(動詞|形容詞)(-|$)/.test(pos ?? "") || term.endsWith("来る")) return;
  const parts = /^(.+?)([ぁ-ゖ]+)$/u.exec(term);
  if (!parts || !/\p{Script=Han}$/u.test(parts[1]) || !origin.startsWith(parts[1])) return;
  const ending = origin.slice(parts[1].length);
  if (!isHiragana(ending) || !hiragana.endsWith(ending) || hiragana.length <= ending.length) return;
  return hiragana.slice(0, -ending.length) + parts[2];
}

const betweenSubjectAndVerb = new Set(["が", "は", "も", "もう", "まだ", "かなり", "だいぶ", "すっかり", "すごく", "ちょっと", "少し"]);

// Match only the words immediately before a polysemous term. A reference to
// an exam earlier in 試験中にペンが落ちた must not turn a falling pen into a failed exam.
function fallingSense(before: string) {
  const lead = before.replace(/(?:また|突然|急に|よく|たまに|すぐ|何度も|何回も)$/, "");
  if (/(?:入試|試験|テスト|面接|審査|選考|抽選)(?:に|は|も|で)?$/.test(lead)) return "fail";
  if (/(?:アプリ|ゲーム|ブラウザ|ソフト|クライアント)(?:が|は|も)?$/.test(lead)) return "crash";
  if (/(?:サーバー?|サイト|鯖|サバ)(?:が|は|も)?$/.test(lead) && !foodContext.test(lead)) return "down";
  if (/(?:回線(?:が|は|も)?|(?:サーバー?|鯖|サバ|通話|ボイチャ|ロビー)から)$/.test(lead)) return "disconnect";
  if (/(?:あと|もう)(?:一|1|１)(?:戦|試合|ゲーム|マッチ)で$/.test(lead)) return "signOff";
  if (/(?:汚れ|シミ|染み|メイク|化粧)(?:が|は|も)?$/.test(lead)) return "comeOff";
}

function gameSense(tokens: readonly {origin: string}[], index: number, target: string) {
  const before = tokens.slice(Math.max(0, index - 3), index).map(t => t.origin).join("");
  const after = tokens.slice(index + 1, index + 5).map(t => t.origin).join("");
  switch (target) {
    case "リス":
      if (/(?:敵|味方|相手)(?:の)?$/.test(before)
        && /^、?(?:[がをは]?(?:変[わえ]|ずら|ズレ|ずれ|湧|固め|潰|読|抑|押さ|反対側|逆)|位置|地点)/.test(after)) return "spawn";
      break;
    case "空前":
      // The usual 空前の… is "unprecedented". A forward aerial can
      // connect, miss, start a combo, or end a stock.
      if (/^(?:[をがもは]?(?:当[たて]|振|置[いく]|差し込|食ら|ガード|狙|撃墜|届|すか|出し|出す)|で(?:撃墜|バースト|仕留|飛ば|落と)|から(?:の)?(?:空|上[強ス]|横[強ス]|つかみ|掴み)|の(?:判定|リーチ|後隙|着地隙|発生))/.test(after)
          || !after.startsWith("の") && /(?:空[上下後ＮN]|小ジャンプ|ジャンプ|着地|崖外)(?:から|に|で)?$/.test(before)) return "aerial";
      break;
    case "撃墜":
      if (/(?:空[上下前後ＮN]|[上下横][強ＢB]|[上下横]スマ(?:ッシュ)?|メテオ|スマッシュ|投げ|コンボ)(?:[での]|から|からの)?$/.test(before)
        || /^(?:ライン|％|%|択|拒否|コンボ)/.test(after)) return "knockout";
      break;
    case "復帰":
      if (/^(?:ルート|阻止|技|距離|力)/.test(after) || /(?:(?:崖外|崖下)から|上[ＢB]で)$/.test(before)) return "recover";
      break;
    case "受け身":
      if (/^[をが]?(?:取|と[るっれ]|ミス|失敗|成功|狩|入力)/.test(after)) {
        if (/(?:壁|崖|ステージ)(?:で|の)?$/.test(before) || /^(?:狩|入力)/.test(after)) return "tech";
        return "breakfall";
      }
      break;
    case "ストック":
      if (/^(?:差|[をが]?(?:奪|落と|削))/.test(after) || /(?:残り[一二三123１２３]|ラスト|相手の[一二三123１２３]?)$/.test(before)) return "life";
      break;
    case "ラグ":
      if (/^(?:[をがは]?(?:敷|洗|汚|ふかふか)|の上)/.test(after) || /(?:床|リビング|寝室)(?:に|の)$/.test(before)) return "rug";
      break;
  }
}

const eventTerms = new Set(["大会", "入り", "当選", "出場", "もつれる", "逆転", "相手", "目玉"]);

function eventSense(tokens: readonly {origin: string}[], index: number, target: string) {
  const before = tokens.slice(Math.max(0, index - 7), index).map(t => t.origin).join("").split(/[、。！？!?]/).at(-1) ?? "";
  const after = tokens.slice(index + 1, index + 5).map(t => t.origin).join("");
  switch (target) {
    case "入り":
      if (/(?:ベスト(?:[0-9０-９]+|エイト|フォー)|[0-9０-９一二三四五六七八九十]+強|決勝|準決勝)$/.test(before)) return "qualified";
      break;
    case "相手":
      if (/(?:初戦|試合|対戦|準々?決勝|決勝|再戦|対局|対決|次の試合)の?$/.test(before)
          || /^(?:[にはがをの]|から|と)?(?:勝|負|戦|倒|挑|対戦|攻撃|先制|守備|反撃|回避|復帰|ストック|動き|手を読|最初のセット)/.test(after)) return "opponent";
      break;
    case "目玉":
      if (/(?:今回|今年|今日|今週|企画|イベント|大会|番組|セール|お祭り|抽選会|展示会)の?$/.test(before)
          || /^(?:商品|企画|景品|賞品)/.test(after)) return "highlight";
      break;
    case "当選":
      if (/(?:選挙|選挙区|議員|市長|知事|議席|議会|立候補|得票)/.test(before)
          || /^(?:確実|回数|した議員|した市長)/.test(after)) return "election";
      break;
    case "大会":
      if (/(?:党|学術|組合|年次|株主|学会|代表者|党員|労働者)$/.test(before)) return "gathering";
      if (/(?:花火|盆踊り|発表|決起|演説|集会)$/.test(before)) return "event";
      break;
    case "出場":
      if (/(?:紅白|歌合戦|歌番組|のど自慢|テレビ番組)[にへ]?(?:初|再)?$/.test(before)) return "perform";
      break;
    case "もつれる":
      if (/(?:試合|勝負|決勝|対戦|セット|延長|最後|最終戦|最終局|本目|戦目)(?:[がはもに]|まで|までも)?$/.test(before)
          || /^て(?:延長|最終)/.test(after)) return "game";
      break;
    case "逆転":
      if (/(?:点差|リード|終盤|試合|[点本局]目|最終回|ロスタイム)(?:を|で|から|に|の)?$/.test(before)
          || /^(?:ゴール|ホームラン|シュート|満塁|優勝)/.test(after)) return "score";
      break;
  }
}

const socialTerms = new Set(["垢", "浮上", "固定", "ピン留め", "草", "神", "鯖", "サバ", "鳩", "伝書鳩", "枠", "沼", "地雷", "炎上", "治安"]);
const foodContext = /(?:皿|まな板|焼き網|箸|床|手|台所|食卓|鍋|冷蔵庫|カゴ|かご|水槽|海)(?:から|に|へ|の)(?:鯖|サバ)?[がはも]?$/;

function socialSense(tokens: readonly {origin: string}[], index: number, target: string) {
  const before = tokens.slice(Math.max(0, index - 5), index).map(t => t.origin).join("");
  const after = tokens.slice(index + 1, index + 5).map(t => t.origin).join("");
  switch (target) {
    case "草":
      // A bare reaction or a punchline. 庭に草生える is still literal.
      if (/(?:庭|畑|公園|道端|地面|空き地|芝生|土|鉢|花壇)(?:に[はも]?|で[はも]?|から|の|は|も)$/.test(before)) break;
      if (/^(?:不可避|すぎ|過ぎ|生え|しか生え|超えて森)/.test(after)
        || /^(?:$|[wｗ笑!?！？。、…])/u.test(after)
          && /(?:^|それは|これは|今のは?|ほんま|マジで|さすがに|流石に|くて|ってて|すぎて|すぎ|のは|動き|反応|言い方|タイミング|ので|[、。！？])$/.test(before)) return "laugh";
      break;
    case "神":
      if (tokens[index].origin.startsWith("神すぎ") || /^(?:すぎ|過ぎ|プレイ|エイム|引き|編集|回だ|動画|アプデ)/.test(after)
          || /(?:今の(?:プレイ)?|このアプデ|この機能|あのプレイ|運営|マジで|ほんとに|ほんまに)(?:が|は|、)?$/.test(before)
            && /^(?:$|[!！。ｗw]|だ|や)/.test(after)) return "amazing";
      break;
    case "サバ":
    case "鯖":
      if (/^を?読[むんみまめ]/.test(after)) return "fudge";
      if (foodContext.test(before)) break;
      if (/^(?:に(?:は|も)?(?:入[るれっ]|ログイン|接続|参加|招待|移[る動っ]|い[るた])|で(?:遊|やろう|対戦|プレイ)|から(?:退出|切断|落ち|抜け)|を(?:立て|建て|変え|移動|移す|借り)|の(?:管理|メンテ|招待|設定|負荷|再起動|人数|アドレス)|[がはも]?(?:重[いくか]|落ち|ダウン|メンテ|再起動))/.test(after)
          || /(?:ゲーム|ディスコ|マイクラ|通話|対戦|海外|欧州|北米)(?:用|の)?$/.test(before)) return "server";
      break;
    case "鳩":
    case "伝書鳩":
      if (/(?:配信|チャット|コメント欄|他枠|枠)(?:中)?(?:での|で|の|は)$/.test(before)
          || /^(?:行為|しないで|するのは)/.test(after)) return "relay";
      break;
    case "枠":
      if (/(?:参加|募集|予約|フレンド|出場|応募|招待)$/.test(before)) return "spot";
      if (/(?:次|今日|昨日|さっき|明日|今夜)の$/.test(before) && /^(?:で(?:続き|や|話|配信)|に移|を取)/.test(after)) return "stream";
      break;
    case "沼":
      if (/(?:一曲|聴い|推し|アニメ|この趣味|カプ|一話|見たら|見てから|すっかり)[^。！？]*$/.test(before)
          && /^(?:に(?:はま|ハマ|落ち)|が深)/.test(after)) return "hooked";
      break;
    case "地雷":
      if (/(?:その話|この話題|その話題|このカプ|そのカプ|ネタバレ|私には|悪気は)[^。！？]*$/.test(before)
          && /^(?:だ|です|なん|を踏|かも|で|だよ|$)/.test(after)) return "sensitive";
      break;
    case "炎上":
      if (/(?:発言|投稿|動画|広告|ツイート|コメント|配信|ポスト|SNS|ネット|謝罪|運営)(?:が|で|は|も|、)?(?:また|なんで|大|プチ|して)?$/i.test(before)) return "backlash";
      break;
    case "治安":
      if (/(?:チャット|配信|コメント欄|コメ欄|サーバー|リプ欄)(?:の|、|は)$/.test(before)) return "chat";
      break;
    case "垢":
      // The same reading あか is grime on the skin. Look for account
      // actions and online settings, never just a following を or が.
      if (/(?:ゲーム|趣味|仕事|ログイン|配信|SNS|推し活|連絡)(?:用)?(?:に|の)?(?:新しい)?$/.test(before)
          || /^(?:[をがはも]?(?:作|つく|変え|消[すし]|凍結|乗っ取|削除|復活|バレ|ばれ|停止|移行|鍵|公開|非公開|フォロー|BAN)|に(?:は|も)?(?:もう)?(?:入れ|ログイン|移[るし]|切り替え)|の(?:プロフ|パスワード|投稿|フォロワー|通知|ID))/.test(after)) return "account";
      break;
    case "浮上":
      if (/(?:久々に|久しぶりに|久し振りに|久しぶりの|久々の|ツイッターに|SNSに|ツイッターで|SNSで|垢で)$/.test(before)
        || /^(?:率|ツイート|したら通知|するたびに通知)/.test(after)) return "online";
      break;
    case "固定":
      if (/(?:いつもの|いつもと同じ)$/.test(before) && /^で(?:ランク|遊|潜|回|や)/.test(after)) return "squad";
      if (/^(?:コメ|ツイ|ポスト|スレ)/.test(after)) return "pin";
      break;
  }
  if ((target === "固定" || target === "ピン留め")
    && /(?:メッセージ|ポスト|ツイート|チャット|投稿|コメント|スレッド|タブ|リンク|リプ|プロフ|一番上|上部)(?:を|に|は|も)?$/.test(before)) return "pin";
}

function counterSense(tokens: readonly {origin: string}[], index: number, target: string) {
  if (!/^[〇零一二三四五六七八九十百千万何0-9０-９]+$/.test(tokens[index - 1]?.origin ?? "")) return;
  const lead = tokens.slice(Math.max(0, index - 6), index - 1).map(t => t.origin).join("");
  const tail = tokens.slice(index + 1, index + 5).map(t => t.origin).join("");
  if (target === "本") {
    if (/(?:映画|作品|長編)(?:を|は|が|も)?$/.test(lead)) return "films";
    if (/(?:動画|映像|ビデオ)(?:を|は|が|も)?$/.test(lead) || /^(?:ずつ|だけ|も)?(?:撮|投稿)/.test(tail)) return "videos";
    if (/(?:水|ジュース|お茶|牛乳|ワイン|ビール|ペットボトル)(?:を|は|が|も)?$/.test(lead)) return "bottles";
    if (/^先取/.test(tail) || /(?:試合|対戦|決勝|勝負)(?:の|を|は|が|で)?$/.test(lead)) return "games";
  }
  if (target === "枚") {
    if (/(?:パン|ハム|チーズ|ベーコン|肉)(?:を|は|が|も)?$/.test(lead) || /^切り/.test(tail)) return "slices";
    if (/(?:皿|お皿|プレート)(?:を|は|が|も)?$/.test(lead)) return "plates";
    if (/(?:写真|画像)(?:を|は|が|も)?$/.test(lead) || /^撮/.test(tail)) return "photos";
    if (/(?:チケット|切符|入場券)(?:を|は|が|も)?$/.test(lead)) return "tickets";
  }
  if (target === "口") {
    if (/^(?:分|だけ|ずつ|で|ほど|も)?(?:飲|の[むんみ])/.test(tail)) return "sips";
    if (/^(?:分|だけ|ずつ|で|ほど|も)?(?:食べ|たべ|かじ|齧|味見)/.test(tail)) return "bites";
    if (/^(?:の)?(?:ガス)?(?:コンロ|こんろ)/.test(tail)) return "burners";
  }
  if (target === "度") {
    if (/(?:気温|温度|室温|水温|体温|熱|角度|室内|外気|お湯|真夏|最高|最低|零下|マイナス|摂氏|華氏)(?:は|が|で|に|約|もう|も|、)*$/.test(lead)
      || /^(?:回転|傾|曲げ|の熱|の(?:お湯|水|角度)|以上の熱|まで(?:上が|下が)|に設定)/.test(tail)) return "degrees";
    if (/^(?:目|め|だけ|きり|でも|も|か|に一|やって|試|見|聞|言|行|会っ)/.test(tail)) return "times";
  }
}

// Pass one semantic cue to the dictionary, keeping the sentence in the renderer.
export function japaneseUsage(tokens: readonly {origin: string}[], index: number, target: string) {
  if (eventTerms.has(target)) return eventSense(tokens, index, target);
  if (target === "爆死") {
    const before = tokens.slice(Math.max(0, index - 6), index).map(t => t.origin).join("").split(/[。！？]/).at(-1) ?? "";
    if (/(?:ガチャ|単発|[十百千0-9０-９]連|課金|天井)/.test(before)) return "gacha";
    if (/(?:地雷|爆弾|爆発|兵士|爆撃|手榴弾|爆薬|空襲)/.test(before)) return "blast";
  }
  if (target === "いける" || target === "惜しい") {
    const before = tokens.slice(Math.max(0, index - 6), index).map(t => t.origin).join("");
    if (target === "いける") {
      if (/(?:花|バラ|薔薇|菊|枝|ユリ|百合|カーネーション)(?:を|も|は)(?:花瓶に)?$/.test(before)) return "flowers";
      if (/(?:店|味|組み合わせ|ラーメン|カレー|お菓子|酒|ビール|つまみ)[はも、が]*(?:意外と|結構|けっこう|なかなか|まあまあ)?$/.test(before)) return "taste";
      if (/(?:曜日?|明日|来週|週末|今夜|今晩|今度|朝|昼|夜|時半?)(?:なら|の夜|から|は)?、?$/.test(before)) return "available";
      if (/(?:ワンチャン|まだ|これなら|ギリギリ|ぎりぎり|余裕|絶対|たぶん|多分|十分|もう一回)$/.test(before)) return "possible";
    } else if (/(?:時間|お?金|手間|労力|命|別れ)(?:も|が|は)$/.test(before)) return "precious";
  }
  if (target === "ワンチャン" || target === "なんなら") {
    const before = tokens.slice(Math.max(0, index - 4), index).map(t => t.origin).join("");
    const after = tokens.slice(index + 1, index + 6).map(t => t.origin).join("");
    if (target === "ワンチャン" && (/(?:うち|家|近所|隣)の$/.test(before)
        || /^(?:の|[がをは、])?(?:お?散歩|しっぽ|尻尾|毛並み|吠え|飼[うっい]|犬種|お?名前|肉球|連れ)/.test(after))) return "dog";
    if (target === "なんなら" && (/^、?(?:結構|けっこう|むしろ|かなり|一番|いちばん|大好き)/.test(after)
        || /^(?:私|僕|俺|自分)の分も/.test(after))) return "even";
  }
  if (target === "出る") {
    // を and から indicate an exit. に can instead introduce what
    // someone enters (大会に出る) or responds to (電話に出る).
    const before = tokens.slice(Math.max(0, index - 5), index).map(t => t.origin).join("");
    if (/(?:電話|着信|通話|インターホン)(?:に[はも]?)?(?:すぐ|全然|早く)?$/.test(before)) return "answer";
    if (/(?:大会|試合|決勝|本選|本戦|予選|選手権|レース|リレー|コンテスト|コンクール|マラソン)(?:に[はも]?|も)$/.test(before)) return "compete";
    if (/(?:テレビ|番組|ドラマ|映画|舞台|ラジオ|ＣＭ|CM)に[はも]?$/.test(before)) return "perform";
    if (/(?:集まり|会議|会合|授業|講義|式典|同窓会|飲み会)に[はも]?$/.test(before)) return "attend";
  }
  if (target === "割る") {
    const before = tokens.slice(Math.max(0, index - 4), index).map(t => t.origin).join("");
    if (/(?:卵|玉子|たまご)(?:を)?(?:[一二三四五六七八九十0-9０-９]+個)?$/.test(before)) return "crack";
    if (/(?:窓|ガラス|皿|コップ|花瓶|鏡|グラス|氷)(?:を)?$/.test(before)) return "break";
    if (/(?:水|お湯|炭酸|ソーダ|牛乳|ジュース|お茶)で$/.test(before)) return "dilute";
    if (/(?:会計|お金|代金|勘定|食事代)(?:を)?(?:人数で)?$/.test(before)) return "split";
  }
  if (target === "つまり" && tokens[index - 1]?.origin !== "の"
      && (!index || /^[、。！？…]$/.test(tokens[index - 1].origin)
        || /^[、。…]$/.test(tokens[index + 1]?.origin ?? ""))) return "summary";
  if (target === "設定") {
    const before = tokens.slice(Math.max(0, index - 3), index).map(t => t.origin).join("");
    const next = tokens[index + 1]?.origin ?? "";
    if (/^(?:す[るれ]|し(?:[たてまなよ]|$)|され|でき)/.test(next)) return "configure";
    if (/(?:物語|話|小説|漫画|キャラ|キャラクター|アニメ|世界観|舞台|時代)(?:の)?$/.test(before)) return "story";
  }
  if (target === "高め" || target === "安め") {
    // The specialist sense in mahjong only applies to a winning tile.
    const after = tokens.slice(index + 1, index + 4).map(t => t.origin).join("");
    if (/^(?:の|で|を)?(?:ツモ|ロン|和了|アガリ|役満|満貫|跳満|倍満|ドラ[一二三123])/.test(after)) return "tile";
  }
  if (target === "降る" || target === "降りる") {
    const before = tokens.slice(Math.max(0, index - 6), index).map(t => t.origin).join("");
    if (target === "降る") {
      const weather = /(雨|雪)[がはも]?(?:まだ|もう|また|かなり|たくさん|少し|そろそろ|すぐ|今にも|強く|激しく){0,3}$/.exec(before);
      if (weather) return weather[1] === "雨" ? "rain" : "snow";
    } else if (/(?:電車|バス|タクシー|地下鉄|新幹線|車|飛行機|船)(?:から|を)$|(?:次|駅|バス停|停留所|終点)で$/.test(before)) {
      return "getOff";
    }
  }
  if (target.endsWith("日") && afterMonth(tokens, index)) return "date";
  if (target === "ちゃう") {
    const prev = tokens[index - 1]?.origin;
    const next = tokens[index + 1]?.origin;
    if (prev === "ん" && /^(?:[?？]|かな|か|やろ)$/.test(next ?? "")) return "guess";
    if (!prev || /^[、。！？「『]$/.test(prev) || prev === "ちゃう" || next === "ちゃう" || next === "やろ") return "different";
  }
  if (target === "ええ" && /^(?:やん|や|ねん|ん|な|か|で)$/.test(tokens[index + 1]?.origin ?? "")) return "good";
  if (target === "とかす" && tokens[index - 1]?.origin === "を"
      && /^(?:髪|髪の毛|毛|前髪)$/.test(tokens[index - 2]?.origin ?? "")) return "comb";
  if (socialTerms.has(target)) {
    return socialSense(tokens, index, target);
  }
  if (target === "おろしたて") {
    const ingredient = tokens[index + (tokens[index + 1]?.origin === "の" ? 2 : 1)]?.origin;
    if (/^(?:大根|だいこん|ダイコン|しょうが|生姜|ショウガ|わさび|ワサビ|にんにく|ニンニク|チーズ|山芋|長芋)$/.test(ingredient ?? "")) return "grated";
  }
  if (target === "ボロボロ" || target === "ぼろぼろ" || target === "ぽろぽろ" || target === "ポロポロ") {
    const before = tokens.slice(Math.max(0, index - 3), index).map(t => t.origin).join("");
    const after = tokens.slice(index + 1, index + 4).map(t => t.origin).join("");
    if (/(?:涙|なみだ)(?:[がをもは])?$/.test(before) || /^と?(?:涙|なみだ)(?:[がをも]|出|こぼ|溢|あふ|流)/.test(after)) return "tears";
  }
  if (target === "沸く") {
    const before = tokens.slice(Math.max(0, index - 5), index).map(t => t.origin).join("");
    if (/(?:観客|会場|観客席|客席|スタンド|場内|ファン|会場全体|客|場|コメント欄|チャット)[がはも、]*(?:一気に|どっと|一斉に|大いに)?$/.test(before)) return "excited";
  }
  if (target === "うまい") {
    const before = tokens.slice(Math.max(0, index - 5), index).map(t => t.origin).join("");
    if (/(?:ラーメン|カレー|ご飯|ごはん|飯|うどん|そば|寿司|鮨|スープ|パン|魚|肉|焼き鳥|餃子|コーヒー|ビール|お茶|ケーキ|アイス)[がはも、]*(?:めっちゃ|本当に|ほんと|マジで|すごく|やっぱり)?$/.test(before)) return "taste";
  }
  if (target === "何" && /^(?:名|枚|個|回|冊|台|匹|球|袋|皿|切れ|箱|粒|段|行|か月|ヶ月|日間|週間|本|話)$/.test(tokens[index + 1]?.origin ?? "")) return "count";
  if (target === "何" && tokens[index + 1]?.origin === "度" && tokens[index + 2]?.origin === "も") return "many";
  if (target === "切り" && tokens[index - 1]?.origin === "枚"
      && /^[一二三四五六七八九十0-9０-９]+$/.test(tokens[index - 2]?.origin ?? "")) return "sliced";
  if (target === "枚" || target === "度" || target === "口" || target === "本") return counterSense(tokens, index, target);
  if (target === "割引" && /^(?:[一二三四五六七八九十1-9１-９]|10|１０)$/.test(tokens[index - 1]?.origin ?? "")) return "tenths";
  if (target === "開く" && tokens[index - 1]?.origin === "を"
      && /^(?:会|会議|集会|同窓会|大会|食事会|勉強会|イベント|パーティー?|講座|ライブ|記者会見)$/.test(tokens[index - 2]?.origin ?? "")) return "hold";
  if (target === "門構え" || target === "下心") {
    const before = tokens.slice(Math.max(0, index - 4), index).map(t => t.origin).join("");
    const after = tokens.slice(index + 1, index + 6).map(t => t.origin).join("");
    if (target === "門構え" && (/(?:立派な|豪華な|見事な|屋敷の|家の|寺の|店の)$/.test(before)
        || /^の(?:家|屋敷|寺|店|建物)/.test(after))) return "entrance";
    if (target === "下心" && (/^(?:[のが]?(?:付く|つく)(?:漢字|字)|の(?:漢字|書き方|筆順))/.test(after)
        || /(?:部首[はが]|心は)[「『]?$/.test(before))) return "radical";
  }
  if (target === "様" && tokens[index - 1]?.origin === "名"
      && /^[〇一二三四五六七八九十百千万何0-9０-９]+$/.test(tokens[index - 2]?.origin ?? "")) return "party";
  if (target === "すむ") {
    const before = tokens.slice(Math.max(0, index - 4), index).map(t => t.origin).join("");
    if (/(?:空気|水|声|音色|夜空|瞳)(?:[がはも])?(?:よく|とても|すごく)?$/.test(before)) return "clear";
    if (/(?:ここ|そこ|あそこ|どこ|街|町|村|家|部屋|日本|東京|大阪|海外)に(?:も|は)?$/.test(before)) return "live";
  }
  if (target === "空前" || target === "撃墜" || target === "復帰" || target === "受け身" || target === "ストック" || target === "ラグ" || target === "リス") {
    return gameSense(tokens, index, target);
  }
  if (target === "徹する" || target === "徹す") {
    if (tokens[index - 1]?.origin === "に") return "focus";
  }
  if (target === "守り") {
    const lead = tokens[index - 2]?.origin;
    const after = tokens.slice(index + 1, index + 3).map(t => t.origin).join("");
    if ((lead === "攻め" && tokens[index - 1]?.origin === "と") ||
        /^(?:に(?:徹|回|入)|を(?:固め|崩|破|強)|が(?:堅|固|強|弱|甘)|と攻め)/.test(after)) return "defense";
  }
  if (target === "サビ") {
    const before = tokens.slice(Math.max(0, index - 3), index).map(t => t.origin).join("");
    const after = tokens.slice(index + 1, index + 4).map(t => t.origin).join("");
    if (/^(?:抜き|ぬき|多め|少なめ)/.test(after) || /(?:寿司|すし|鮨)(?:の|は|に)$/.test(before)) return "wasabi";
    if (/^(?:[をが]?落と|を?取[るっりれ]|が(?:つい|付い|出[たてる])|止め)/.test(after)
        || /(?:チェーン|金属|鉄|自転車|包丁|ボルト|水道管)の$/.test(before)) return "rust";
  }
  if (target === "沼る") {
    const prev = tokens[index - 1]?.origin;
    if (prev === "で" || prev === "時間" || prev === "日間" || prev === "連敗") return "stuck";
  }
  if (target === "詰む") {
    const prev = tokens[index - 1]?.origin;
    if ((prev === "が" || prev === "の") && tokens[index - 2]?.origin === "目") return "weave";
  }
  if (target === "テンパる") {
    const lead = tokens.slice(Math.max(0, index - 5), index).map(t => t.origin).join("");
    if (/(?:麻雀|マージャン|一巡目|ツモ|配牌|リーチ)[^。、！？]*$/.test(lead)) return "mahjong";
  }
  if (target === "落ちる" || target === "抜ける" || target === "誤爆" || target === "切り抜き") {
    const before = tokens.slice(Math.max(0, index - 6), index).map(t => t.origin).join("");
    if (target === "落ちる") return fallingSense(before);
    if (target === "抜ける" && /(?:チーム|グループ|ギルド|ロビー|パーティー?|通話|ボイチャ|部屋|サーバー?)(?:から|を)?$/.test(before)) return "leave";
    if (target === "切り抜き" && /(?:動画|配信|生放送|ライブ|ゲーム実況|アーカイブ)(?:から)?の?$/.test(before)) return "clip";
    if (target === "誤爆" && /(?:チャット|メッセージ|コメント|グループ|メール|リプ|投稿|DM|ＬＩＮＥ|LINE|ツイート)(?:に|で|を|の|へ)?$/i.test(before)) return "wrongChat";
    return;
  }
  if (target !== "空く" && target !== "減る") return;
  for (let i = index - 1; i >= 0 && index - i <= 4; i--) {
    const word = tokens[i].origin;
    if (betweenSubjectAndVerb.has(word)) continue;
    return /^(?:お腹|おなか|小腹|腹|はら)$/.test(word) ? "hungry" : undefined;
  }
}
