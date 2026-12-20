import type { ConversationToken } from '../components/Meaning/relatedPhrases';
import type { GrammarLine, JpGrammarEntry } from '../types/jpGrammar';
import {garuEnding, stemBeforeReru, tagaruStart} from '../../main/handler/languages/verbConjugation';

type Token = ConversationToken;
type Guard = (previous: Token | undefined, first: Token, next: Token | undefined) => boolean;
type Hit = { id: string; start: number; end: number; from: number; to: number };
export interface GrammarMatch extends GrammarLine {
  entry: JpGrammarEntry;
}

const verb = (token?: Token) => token?.pos?.startsWith('動詞') === true;
const predicate = (token?: Token) => verb(token) || token?.pos?.startsWith('形容詞') === true;
// Potential forms (泳げる → 泳ぐ) can also precede a nominalizer.
const plainVerb = (token?: Token) => verb(token) && (token?.basicForm === token?.origin || token!.origin.endsWith('る'));
const pastVerb = (token?: Token) => verb(token) && /[ただ]$/.test(token!.origin);
const plainOrNegative = (token?: Token) => plainVerb(token) || (verb(token) && token!.origin.endsWith('ない'));
const clause = (token?: Token) => predicate(token) || token?.pos?.startsWith('助動詞') === true;
const boundary = (token?: Token) => !token?.origin || /[\s\p{P}\p{S}]/u.test(token.origin)
  || !!(token.userDictionaryId || token.userDictionarySource || token.aiRetokenized)
  || token.userDictionaryMeaning !== undefined;
const endOfClause = (token?: Token) => !token || /^[。？！!?、,」』\s]/u.test(token.origin);
const afterVerbStem = (token?: Token) => verb(token) && token?.origin !== token?.basicForm
  && !/(?:た|だ|て|で|ない|ます|せん|る)$/.test(token!.origin);

// Only reviewed constructions. A catalog form may be a particle, a different
// sense of another entry, or a description like “い-adjectives”.
const aligned = new Map<string, { id: string; guard?: Guard }[]>();
function forms(id: string, variants: string, guard?: Guard) {
  for (const surface of variants.split(' ')) {
    const rules = aligned.get(surface) ?? [];
    rules.push({ id, guard });
    aligned.set(surface, rules);
  }
}
forms('N5-8', 'どんな', (_, first, next) => first.origin === 'どんな' && next?.pos?.startsWith('名詞') === true);
forms('N5-9', 'どうして', (_, first) => first.origin === 'どうして');
forms('N5-10', 'どうやって');
forms('N5-13', 'がほしい が欲しい がほしかった が欲しかった', p => p?.pos?.startsWith('名詞') === true);
forms('N5-15', 'ほうがいい 方がいい ほうが良い 方が良い', p => pastVerb(p) || (verb(p) && p!.origin.endsWith('ない')));
forms('N5-26', 'けれども');
forms('N5-30', '前に まえに', plainVerb);
forms('N5-45', 'んです んだ んでした んだった', clause);
forms('N5-52', 'のです のだ のでした', clause);
forms('N5-53', 'のが下手', plainVerb);
forms('N5-54', 'のが上手', plainVerb);
forms('N5-55', 'のが好き', plainVerb);
forms('N5-59', 'をください を下さい', p => p?.pos?.startsWith('名詞') === true);
forms('N5-60', 'しかし', (_, first) => first.origin === 'しかし');
forms('N5-61', 'すぎる 過ぎる すぎた 過ぎた すぎます 過ぎます', afterVerbStem);
forms('N5-74', 'つもり つもりだ つもりです', plainOrNegative);
forms('N5-77', 'はどうですか はいかがですか', p => !!p && !/^(体調|調子|具合|気分|状況|様子|天気)$/.test(p.origin));
forms('N4-2', '間に あいだに', p => pastVerb(p) || (verb(p) && /[てで]い?る$/.test(p!.origin)));
forms('N4-4', '後で あとで', pastVerb);
forms('N4-6', '場合は 場合には', p => clause(p) || p?.origin === 'の' || p?.origin === 'な');
forms('N4-10', 'でございます でございました', p => p?.pos?.startsWith('名詞') === true);
forms('N4-13', 'が必要', p => p?.pos?.startsWith('名詞') === true);
forms('N4-17', 'ございます ございました', p => p?.origin === 'が' || p?.origin === 'も');
forms('N4-19', 'はずだ はずです はずだった はずでした');
forms('N4-20', 'はずがない はずない はずがありません はずがなかった');
forms('N4-21', '必要がある 必要があります 必要があった 必要がない', plainVerb);
forms('N4-26', 'かどうか');
forms('N4-27', 'かしら', (_, first) => first.pos?.startsWith('助詞') === true);
forms('N4-29', 'かもしれない かもしれません かも知れない かも知れません かもしれなかった かもしんない');
forms('N4-29', 'かも', (p, first, next) => !!p && !first.pos?.startsWith('名詞')
  && (endOfClause(next) || /^(ね|よ|な)$/.test(next!.origin)));
forms('N4-35', 'ことがある ことがあります こともある こともあります', plainVerb);
forms('N4-36', 'ことができる ことができます ことができない ことができません ことができた ことができました ことが出来る ことが出来ます', plainVerb);
forms('N4-37', 'ことになる ことになった ことになります ことになりました', plainOrNegative);
forms('N4-38', 'ことにする ことにした ことにします ことにしました ことにしている ことにしてる', plainOrNegative);
forms('N4-41', 'までに', p => !!p && !/^(ここ|そこ|どこ|あそこ)$/.test(p.origin));
forms('N4-43', 'または 又は', (_, first) => first.pos?.startsWith('接続詞') === true);
forms('N4-44', 'みたいだ みたいです みたいだった みたいでした', (_, first) => first.origin.startsWith('みたい') && !verb(first));
forms('N4-45', 'みたいな', (_, first, next) => !verb(first) && next?.pos?.startsWith('名詞') === true);
forms('N4-46', 'みたいに', (_, first) => first.origin.startsWith('みたい') && !verb(first));
forms('N4-57', 'に気がつく に気がついた に気が付く に気が付いた に気がつきました');
forms('N4-60', 'にくい にくく にくかった にくくて', afterVerbStem);
forms('N4-62', 'のに', (p, first) => clause(p) && first.pos?.startsWith('助詞') === true);
forms('N4-63', 'のに', (p, first, next) => plainVerb(p) && first.origin === 'の'
  && /^(便利|必要|使う|使い|使える|役立つ|役に立つ|かかる|かかった)$/.test(next?.origin ?? ''));
forms('N4-76', 'さすが 流石', (_, first, next) => !first.pos?.startsWith('名詞-固有名詞') && next?.origin !== 'に');
forms('N4-79', 'それでも', (_, first) => first.origin === 'それでも');
forms('N4-80', 'そうだ そうです そうだった そうでした', p => clause(p) && !afterVerbStem(p));
forms('N4-83', 'ばかり ばっかり ばかりだ ばかりです', pastVerb);
forms('N4-84', 'ところ ところだ ところです ところだった', (p, _, next) =>
  pastVerb(p) && (endOfClause(next) || /^(だ|です|な|なん|よ|だよ)$/.test(next!.origin)));
forms('N4-108', 'と言ってもいい といってもいい と言っても良い と言ってもいいです', clause);
forms('N4-110', 'ということ と言うこと', clause);
forms('N4-111', 'と言われている といわれている と言われてる と言われています', clause);
forms('N4-112', 'と聞いた と聞きました と聞いている と聞いています', clause);
forms('N4-113', 'と思う と思った と思います と思いました と思ってる と思っている と思わない とおもう とおもいます', clause);
forms('N4-120', 'やすい やすく やすかった やすくて', afterVerbStem);
forms('N4-123', '予定だ 予定です 予定だった 予定でした', p => plainVerb(p) || p?.origin === 'の');
forms('N4-125', 'のように のような', p => p?.pos?.startsWith('名詞') === true);
forms('N4-126', 'ようになった ようになる ようになりました ようになります ようになって', plainOrNegative);
forms('N4-127', 'ようにする ようにした ようにします ようにしてる ようにしている ようにしています', plainOrNegative);
forms('N4-131', 'づらい づらく づらかった づらくて', afterVerbStem);
forms('N3-3', 'あまりにも 余りにも');
forms('N3-10', 'ばかりでなく ばかりではなく');
forms('N3-11', 'べきだ べきだった べきです べきでした', plainVerb);
forms('N3-12', 'べきではない べきじゃない べきではありません べきではなかった べきじゃなかった', plainVerb);
forms('N3-17', 'だけでなく だけじゃなく');
forms('N3-19', 'だらけ', (_, first) => first.origin === 'だらけ');
forms('N3-21', 'どうしても');
forms('N3-22', 'ふりをする ふりをした ふりをして ふりをしている ふりをしてる ふりして ふりした', p => p?.origin === 'の' || clause(p));
forms('N3-27', 'ごとに 毎に', p => plainVerb(p) || p?.pos?.startsWith('名詞') === true);
forms('N3-35', 'か何か かなんか', p => p?.pos?.startsWith('名詞') === true);
forms('N3-38', '代わりに かわりに', p => p?.origin === 'の' || plainVerb(p));
forms('N3-45', 'っけ', (_, first) => first.pos?.startsWith('助詞') === true);
forms('N3-50', 'ことになっている ことになっています ことになってる', plainOrNegative);
forms('N3-54', 'くせに', p => clause(p) || p?.origin === 'の');
forms('N3-59', 'もしかしたら');
forms('N3-61', '向けの 向けに', p => p?.pos?.startsWith('名詞') === true);
forms('N3-63', 'むしろ', (_, first) => !first.pos?.startsWith('名詞'));
forms('N3-70', 'なるべく', (_, first) => first.origin === 'なるべく');
forms('N3-71', 'なぜなら 何故なら');
forms('N3-73', 'に違いない に違いありません に違いなかった');
forms('N3-74', 'に反して に反し');
forms('N3-76', 'に関する に関して に関し');
forms('N3-77', 'に代わって にかわって');
forms('N3-78', 'に比べて にくらべて');
forms('N3-80', 'において における', (_, first) => first.pos?.startsWith('助詞') === true && first.origin.startsWith('にお'));
forms('N3-83', 'にしては', p => p?.pos?.startsWith('名詞') === true || plainVerb(p));
forms('N3-84', 'に対して');
forms('N3-85', 'にとって');
forms('N3-86', 'について', (_, first) => first.origin === 'について' && first.pos?.startsWith('助詞') === true);
forms('N3-87', 'につれて');
forms('N3-89', 'によると によれば');
forms('N3-91', 'のでしょうか んでしょうか', clause);
forms('N3-92', 'を中心に を中心として');
forms('N3-94', 'を込めて をこめて', p => /^(気持ち|心|思い|想い|願い|祈り|愛|愛情|感謝|敬意|期待|魂|真心|力|意味)$/.test(p?.origin ?? ''));
forms('N3-95', 'を通じて を通して', p => /^(友人|知人|友達|友だち|人|仲介|同僚|紹介|先輩|先生|親戚|家族|会社|学校|代理店|ネット|インターネット|SNS|メディア|配信|ゲーム|活動|交流|経験|仕事|勉強)$/.test(p?.origin ?? ''));
forms('N3-96', 'おかげで お陰で');
forms('N3-97', 'っぱなし', p => !!p);
forms('N3-98', 'っぽい っぽく っぽかった っぽくて っぽくない', p => !!p);
forms('N3-102', '最中に', p => p?.origin === 'の' || (verb(p) && /[てで]い?る$/.test(p!.origin)));
forms('N3-105', 'せいで', p => clause(p) || p?.origin === 'の');
forms('N3-108', 'しかない しかありません しかなかった', plainVerb);
forms('N3-110', 'それとも', (_, first) => first.origin === 'それとも');
forms('N3-113', 'すなわち 即ち');
forms('N3-117', 'たびに 度に', p => plainVerb(p) || p?.origin === 'の');
forms('N3-122', '例えば たとえば');
forms('N3-136', 'と言えば といえば と言ったら', p => p?.pos?.startsWith('名詞') === true);
forms('N3-138', 'といっても と言っても', (_, __, next) => !/^(いい|良い|いけない|いいです)$/.test(next?.origin ?? ''));
forms('N3-139', 'ということだ ということです ということだった ということでした', clause);
forms('N3-140', 'というのは と言うのは');
forms('N3-141', 'と言うと というと', p => p?.pos?.startsWith('名詞') === true);
forms('N3-142', 'というより と言うより');
forms('N3-147', 'ところで', (_, first) => first.pos === '接続詞');
forms('N3-153', 'とは限らない とは限りません とはかぎらない');
forms('N3-156', 'ついでに', p => p?.origin === 'の' || plainVerb(p) || pastVerb(p));
forms('N3-157', 'つまり', (_, first) => first.pos === '接続詞');
forms('N3-163', 'は別として');
forms('N3-164', 'はもちろん は勿論');
forms('N3-167', 'わけではない わけじゃない わけではありません わけじゃありません わけでもない');
forms('N3-168', 'わけがない わけがありません');
forms('N3-169', 'わけにはいかない わけにはいきません わけには行かない', plainOrNegative);
forms('N3-171', 'わざと', (_, first) => first.origin === 'わざと');
forms('N3-175', 'ような気がする ような気がした ような気がします ような気がして', clause);
forms('N3-177', 'ように見える ように見えた ように見えます ように見えて', clause);
forms('N2-1', 'あげく 挙げ句 挙句 あげくに 挙げ句に', p => pastVerb(p) || p?.origin === 'の');
forms('N2-2', 'あるいは 或いは');
forms('N2-5', 'ばかりか', (_, __, next) => !!next && !/^[？?。]$/.test(next.origin));
forms('N2-6', 'ばかりに', pastVerb);
forms('N2-7', 'ちなみに 因みに');
forms('N2-9', 'だけあって');
forms('N2-10', 'だけましだ だけマシだ だけましです だけマシです');
forms('N2-12', 'だけのことはある だけのことはあった だけのことはあります');
forms('N2-15', 'でしかない でしかなかった でしかありません');
forms('N2-16', 'どころじゃない どころではない どころじゃなかった どころではありません');
forms('N2-17', 'どころか');
forms('N2-18', 'どうやら');
forms('N2-19', 'どうせ', (_, first) => first.origin === 'どうせ');
forms('N2-24', 'がきっかけで がきっかけとなって');
forms('N2-29', '一応 いちおう');
forms('N2-33', 'いきなり');
forms('N2-34', '一気に');
forms('N2-35', '一方で');
forms('N2-36', 'いわゆる 所謂');
forms('N2-37', 'いよいよ');
forms('N2-39', 'かのように かのようだ かのような', clause);
forms('N2-40', 'かと思ったら かとおもったら', pastVerb);
forms('N2-44', '甲斐があった かいがあった 甲斐がある かいがある', p => pastVerb(p) || p?.origin === 'の');
forms('N2-45', 'かねない かねません かねなかった', afterVerbStem);
forms('N2-46', 'かねます かねる かねました', afterVerbStem);
forms('N2-47', 'から言うと からいうと から言えば', p => p?.pos?.startsWith('名詞') === true);
forms('N2-48', 'からこそ', clause);
forms('N2-50', 'からには', clause);
forms('N2-52', 'からすると からすれば', p => p?.pos?.startsWith('名詞') === true);
forms('N2-53', 'からといって からと言って からって', clause);
forms('N2-54', 'っこない', afterVerbStem);
forms('N2-58', 'ことなく', plainVerb);
forms('N2-60', 'ことにはならない ことにはなりません', clause);
forms('N2-61', 'くせして', p => clause(p) || p?.origin === 'の');
forms('N2-66', 'もかまわず も構わず');
forms('N2-70', 'ものだから もんだから', clause);
forms('N2-73', 'もんか ものか', plainVerb);
forms('N2-75', 'ものの', p => clause(p) && !afterVerbStem(p));
forms('N2-86', 'にあたって に当たって にあたり', (_, first) => first.origin.length > 1 && first.pos?.startsWith('助詞') === true);
forms('N2-87', 'にほかならない に他ならない にほかなりません');
forms('N2-88', 'に限らず');
forms('N2-91', 'に関わらず にかかわらず');
forms('N2-92', 'に関わる にかかわる');
forms('N2-93', 'に決まっている に決まってる に決まっています');
forms('N2-94', 'に越したことはない に越したことはありません');
forms('N2-95', 'に応えて にこたえて');
forms('N2-96', 'に加えて にくわえて');
forms('N2-97', 'に基づいて に基づく にもとづいて にもとづく');
forms('N2-99', 'に応じて に応じた におうじて');
forms('N2-100', 'に際して に際し');
forms('N2-101', 'に先立ち に先立って に先立つ');
forms('N2-102', 'にせよ', p => !!p && !/^(いずれ|何|どちら)$/.test(p.origin));
forms('N2-106', 'に沿って にそって');
forms('N2-107', 'に相違ない に相違ありません');
forms('N2-108', 'に過ぎない にすぎない にすぎません に過ぎません');
forms('N2-109', 'に伴って に伴い にともなって');
forms('N2-112', 'にわたって にわたり にわたる');
forms('N2-113', 'にもかかわらず にも関わらず');
forms('N2-118', 'のみならず');
forms('N2-120', '抜きにして 抜きにした 抜きで');
forms('N2-122', 'を契機に を契機として');
forms('N2-123', 'をめぐって を巡って をめぐる', (_, first) => first.pos?.startsWith('助詞') === true && first.origin.length > 1);
forms('N2-124', 'をもとに を元に を基に をもとにして', (_, __, next) => !/^(?:戻|もど)/.test(next?.origin ?? ''));
forms('N2-125', 'を除いて を除き を除く');
forms('N2-126', 'を問わず をとわず');
forms('N2-128', 'おまけに', p => !p);
forms('N2-130', '恐れがある 恐れがあります おそれがある おそれがあります');
forms('N2-131', '及び および', (_, first) => !verb(first));
forms('N2-133', '幸いなことに');
forms('N2-135', 'せっかく 折角');
forms('N2-136', 'せめて', (_, first) => !verb(first));
forms('N2-140', 'しかも', (_, first) => first.origin === 'しかも');
forms('N2-142', 'それなのに');
forms('N2-143', 'それなら', (_, first) => first.origin === 'それなら');
forms('N2-144', 'それにしても');
forms('N2-145', 'そう言えば そういえば', p => !p);
forms('N2-149', '少なくとも すくなくとも');
forms('N2-150', '直ちに ただちに');
forms('N2-165', 'と同時に');
forms('N2-167', 'というふうに という風に');
forms('N2-168', 'ということは という事は', clause);
forms('N2-169', 'というものだ というものです');
forms('N2-170', 'というものではない というものじゃない というものではありません');
forms('N2-171', 'と考えられる と考えられます', clause);
forms('N2-173', 'とっくに');
forms('N2-180', 'つつある つつあります つつあった', afterVerbStem);
forms('N2-182', 'はもとより');
forms('N2-183', 'はともかく はともかくとして');
forms('N2-187', 'よっぽど よほど');
forms('N2-189', 'よりほかない よりほかはない よりほかありません', plainVerb);
forms('N2-193', '要するに');
forms('N2-194', 'ざるを得ない ざるを得なかった ざるを得ません ざるをえない', p => verb(p) || p?.origin === 'せ');
forms('N1-1', '敢えて あえて', (_, first) => first.origin === '敢えて' || first.origin === 'あえて' && !verb(first));
forms('N1-2', 'あくまでも');
forms('N1-3', '案の定');
forms('N1-4', 'あらかじめ 予め');
forms('N1-5', 'あっての', p => p?.pos?.startsWith('名詞') === true);
forms('N1-21', 'でも何でもない でもなんでもない でも何でもありません');
forms('N1-22', 'でなくてなんだろう でなくて何だろう でなくて何だ');
forms('N1-23', 'ではあるまいか');
forms('N1-24', 'ではあるまいし じゃあるまいし');
forms('N1-25', 'では済まない ではすまない じゃ済まない じゃすまない');
forms('N1-27', 'が早いか', plainVerb);
forms('N1-33', '羽目になった 羽目になる はめになる はめになった', plainVerb);
forms('N1-34', 'ほどのことではない ほどのことじゃない');
forms('N1-35', 'ほうがましだ ほうがマシだ 方がましだ 方がマシだ', pastVerb);
forms('N1-37', 'いかんでは 如何では');
forms('N1-38', 'いかんにかかわらず いかんに関わらず');
forms('N1-41', 'いかにも');
forms('N1-42', 'いずれにしても いずれにしろ いずれにせよ');
forms('N1-44', 'か否か');
forms('N1-45', 'かと思いきや');
forms('N1-47', '甲斐もなく かいもなく', p => pastVerb(p) || p?.origin === 'の');
forms('N1-48', '可能性がある 可能性があります', clause);
forms('N1-55', 'きりがない キリがない 切りがない');
forms('N1-57', '極まりない 極まりなく');
forms('N1-62', 'この上ない この上なく');
forms('N1-63', 'こともあって', clause);
forms('N1-64', 'ことなしに', plainVerb);
forms('N1-65', 'ことのないように', plainVerb);
forms('N1-70', 'までもない までもありません', plainVerb);
forms('N1-74', 'まるっきり');
forms('N1-76', 'も同然だ も同然です も同然だった');
forms('N1-77', 'もさることながら');
forms('N1-79', 'もはや');
forms('N1-85', 'もしくは 若しくは');
forms('N1-96', '何しろ なにしろ');
forms('N1-97', 'ならでは ならではの');
forms('N1-98', 'ならいざ知らず');
forms('N1-105', 'に値する に値します');
forms('N1-107', 'に引き換え にひきかえ');
forms('N1-109', 'に至るまで');
forms('N1-110', 'に至っても');
forms('N1-111', 'に至っては');
forms('N1-112', 'に言わせれば に言わせると');
forms('N1-113', 'に限ったことではない に限ったことじゃない');
forms('N1-116', 'にかこつけて');
forms('N1-117', 'にかまけて');
forms('N1-118', 'に難くない にかたくない', plainVerb);
forms('N1-119', 'にまつわる');
forms('N1-120', 'に則って にのっとって');
forms('N1-121', 'に先駆けて に先がけて');
forms('N1-125', 'に即して に即した');
forms('N1-129', 'に照らして');
forms('N1-130', 'にとどまらず に留まらず');
forms('N1-131', 'には無理がある には無理があります');
forms('N1-134', 'にもほどがある にも程がある');
forms('N1-135', 'にも増して にもまして');
forms('N1-136', 'には当たらない にはあたらない', plainVerb);
forms('N1-137', 'には及ばない には及びません', p => plainVerb(p) || (verb(p) && /(?:いただく|頂く)$/.test(p!.origin)));
forms('N1-143', 'を踏まえて をふまえて を踏まえ');
forms('N1-144', 'を経て');
forms('N1-146', 'をいいことに を良いことに');
forms('N1-148', 'を限りに');
forms('N1-149', 'を兼ねて');
forms('N1-150', 'を皮切りに');
forms('N1-151', 'を機に');
forms('N1-153', 'をものともせず');
forms('N1-154', 'をもちまして をもって を以て', p => /^(本日|本年|明日|今回|今日|今月|来月|時|分|月|末|日|年度|限り|以上|これ|ここ)$/.test(p?.origin ?? ''));
forms('N1-157', 'を境に をさかいに');
forms('N1-158', 'を余儀なくされた を余儀なくされる を余儀なくされました');
forms('N1-159', 'をよそに');
forms('N1-160', 'を前提として を前提に');
forms('N1-166', 'さもないと');
forms('N1-172', '術がない すべがない', plainVerb);
forms('N1-195', 'と相まって とあいまって');
forms('N1-199', 'といえども と言えども');
forms('N1-200', 'と言えなくもない といえなくもない');
forms('N1-206', 'といったところです といったところだ');
forms('N1-207', 'というわけだ というわけです');
forms('N1-208', 'というわけではない というわけじゃない っていうわけじゃない というわけではありません');
forms('N1-213', 'となると ともなると');
forms('N1-215', 'ときたら と来たら', p => p?.pos?.startsWith('名詞') === true);
forms('N1-219', 'ともすれば');
forms('N1-221', 'とりわけ');
forms('N1-223', 'とっさに 咄嗟に');
forms('N1-226', 'とはいえ');
forms('N1-227', 'とは比べものにならない とは比べ物にならない');
forms('N1-228', 'とは打って変わって とはうってかわって');
forms('N1-234', 'はどうであれ');
forms('N1-235', 'はおろか');
forms('N1-236', 'はさておき');
forms('N1-237', 'をそっちのけで');
forms('N1-239', 'や否や やいなや', plainVerb);

// The native analyzer folds auxiliaries into a verb, e.g. 忘れちゃった.
// Only start *inside* a predicate and end at a token boundary. For unmerged
// completions the same rule can consume the next few whole tokens.
const endings: [string, RegExp, 'both'?][] = [
  ['N5-1', /[ちじ]ゃいけ(?:ない|ません)$/],
  ['N5-31', /ませんか$/],
  ['N5-32', /ましょう$/],
  ['N5-33', /ましょうか$/],
  ['N5-39', /ないで(?:ください|下さい)$/],
  ['N5-40', /なくても?(?:いい|良い|よかった)(?:ですか|です)?$/],
  ['N5-41', /(?:なくちゃ|なきゃ)(?:いけない|いけません)?$/],
  ['N5-42', /なくてはいけ(?:ない|ません)$/],
  ['N5-43', /なくてはな(?:らない|りません)$/],
  ['N5-44', /くな(?:る|った|りたい|ります|りました|って)$/, 'both'],
  ['N5-61', /(?:す|過)ぎ(?:る|た|ます|ました|て|ない)$/, 'both'],
  ['N5-62', /[ただ]こと[がはも]?(?:ある|あった|ありました|あります|ありません|ない|なかった|ありませんでした)$/],
  ['N5-63', /た(?:い|かった|くない|くなかった|くて|くありません)$/],
  ['N5-64', /[ただ]り$/, 'both'],
  ['N5-65', /[てで]あ(?:る|った|ります|りました)$/],
  ['N5-66', /[てで](?:い?る|います|い?ない|いません|い?なくて|い?なかった|いませんでした)$/],
  ['N5-67', /[てで]から$/],
  ['N5-68', /[てで](?:ください|下さい)$/],
  ['N5-69', /[てで]はいけ(?:ない|ません)$/],
  ['N5-70', /[てで]も(?:いい|良い)(?:ですか|です)?$/],
  ['N4-50', /ながら$/],
  ['N4-52', /なければいけ(?:ない|ません)$/],
  ['N4-53', /なければな(?:らない|りません|らなかった)$/],
  ['N4-75', /させて(?:ください|下さい)$/],
  ['N4-81', /そう(?:だ|です|だった|でした)?$/, 'both'],
  ['N4-82', /そう[にな]$/, 'both'],
  ['N4-87', /[ただ]ら$/, 'both'],
  ['N4-88', /[ただ]らどう(?:ですか)?$/],
  ['N4-89', /[ただ]ら(?:いい|良い)ですか$/],
  ['N4-91', /[てで]あげ(?:る|た|ます|ました|て|よう|たい|ましょう)$/],
  ['N4-92', /[てで](?:ほ|欲)し(?:い|かった|くない)$/],
  ['N4-93', /[てで](?:い|行)(?:く|った|きます|きました|こう|って|かない)$/],
  ['N4-94', /[てで](?:い?た|いました)$/],
  ['N4-95', /[てで](?:いただけ|頂け)ませんか$/],
  ['N4-96', /[てで]くれ(?:る|た|て|ます|ました|ない|ません|ませんか|たら)$/],
  ['N4-97', /[てで](?:くる|きた|きて|きます|きました|こない|きちゃった|来る|来た|来ます|来ました)$/],
  ['N4-98', /[てで]み(?:る|た|て|たら|よう|ます|ました|たい|たくて|たかった|たくない|たくなかった|てください|ませんか|ましょう|ない|なかった)$/],
  ['N4-99', /[てで]もら(?:う|った|って|える|えた|えませんか|います|いました|いたい|おう)$/],
  ['N4-100', /(?:[てで]お|[とど])(?:く|こう|いた|いて|きます|きました|かない)$/],
  ['N4-101', /(?:[てで]しま|[ちじ]ゃ)(?:う|った|って|います|いました|いそう|わない|おう)$/],
  ['N4-102', /[てで]すみません(?:でした)?$/],
  ['N4-103', /[てで]や(?:る|った|ろう|りたい|って|ります)$/],
  ['N4-104', /[てで](?:よ|良)かった$/],
  ['N4-105', /[てで]い?(?:る|た)ところ$/],
  ['N4-106', /[てで]も$/, 'both'],
  ['N3-5', /ば(?:いい|良い)$/, 'both'],
  ['N3-6', /ば(?:よ|良)かった$/, 'both'],
  ['N3-11', /べき(?:だ|です|だった|でした)$/],
  ['N3-12', /べき(?:では|じゃ)(?:ない|ありません|なかった)$/],
  ['N3-65', /ないことはない$/, 'both'],
  ['N3-98', /っぽ(?:い|く|かった|くて|くない)$/, 'both'],
  ['N3-111', /そうもない$/],
  ['N3-124', /[てで]ばっ?かりい(?:る|た|ます|ました)$/],
  ['N3-125', /[てで](?:ごらん|御覧)$/],
  ['N3-126', /[てで]初めて$/],
  ['N3-127', /[てで]からでないと$/],
  ['N3-128', /[てで]しょうがない$/, 'both'],
  ['N3-129', /[てで](?:済|す)(?:む|んだ|みます|みました|んで)$/],
  ['N3-130', /[てで]はいけないから$/],
  ['N3-131', /[てで]い?る場合(?:じゃ|では)ない$/],
  ['N3-133', /[てで]も(?:始|はじ)まらない$/],
  ['N3-134', /[てで]も(?:かま|構)(?:いませんか?|わない)$/],
  ['N3-135', /[てで]もしょうがない$/],
  ['N2-154', /[てで]以来$/],
  ['N2-159', /[てで]たまらない$/, 'both'],
  ['N2-163', /[てで]はならない$/],
];

const gapRules = new Map([['まだ', 'N5-28'], ['あまり', 'N4-3'], ['なかなか', 'N4-51'], ['全然', 'N4-130']]);

const freshWords = new Set(('焼きたて 作りたて 淹れたて 入れたて いれたて 揚げたて 茹でたて 覚えたて なりたて 始めたて 撮りたて ' +
  'できたて 出来たて 搾りたて とれたて 採れたて おろしたて 炊きたて 生まれたて').split(' '));

// Some adjectives keep their own lemma in the analyzer (寒がる → 寒い).
// Others have a lexical verb. Never treat every verb like つながる as がる.
const feelingVerbs = new Set(('怖がる こわがる 恐がる 欲しがる ほしがる 痛がる いたがる 寒がる 暑がる ' +
  '恥ずかしがる 嫌がる いやがる 悔しがる 面白がる うらやましがる 羨ましがる 寂しがる さびしがる').split(' '));

function reruStart(token: Token) {
  if (!verb(token) || !token.basicForm || token.origin === token.basicForm) return;
  const stem = stemBeforeReru(token.basicForm, token.conjugatedType);
  if (stem && token.origin.startsWith(stem)
    && /^れ(?:る|た|て|てる|ている|ない|なかった|なくて|ます|ました|ません(?:でした)?)$/.test(token.origin.slice(stem.length))) {
    return stem.length;
  }
}

// Avoid labelling ambiguous honorifics just because a verb ends in れる.
// Look for an explicit agent, optionally followed by the affected object.
function passiveAgent(tokens: readonly Token[], i: number) {
  const ni = tokens[i - 1]?.origin === 'を' ? i - 3 : i - 1;
  if (ni < 1 || tokens[ni]?.origin !== 'に' || tokens.slice(ni - 1, i).some(boundary)) return false;
  return /^(?:人|友達|先生|先輩|親|母|父|兄|姉|弟|妹|子供|子ども|彼|彼女|誰|誰か|みんな|上司|相手|犬|猫|客|店員|さん|ちゃん|くん)$/.test(tokens[ni - 1].origin);
}

function findHits(tokens: readonly Token[], offsets: number[], includeNested = false): Hit[] {
  const hits: Hit[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const first = tokens[i];
    if (boundary(first)) continue;
    const previous = boundary(tokens[i - 1]) ? undefined : tokens[i - 1];
    const isVerb = verb(first);
    const isPredicate = predicate(first);
    const gapId = gapRules.get(first.origin);
    const add = (id: string, start: number, to: number, from = i) =>
      hits.push({ id, start: offsets[i] + start, end: offsets[to + 1], from, to });

    if (freshWords.has(first.origin)) add('N3-120', first.origin.length - 2, i);
    if (isPredicate && first.basicForm && first.origin.includes('が')) {
      const wish = isVerb ? tagaruStart(first.basicForm, first.origin) : undefined;
      if (wish !== undefined) add('N4-86', wish, i);
      else {
        const ending = garuEnding.exec(first.origin);
        if (ending && ending.index > 0) {
          const stem = first.origin.slice(0, ending.index);
          if (isVerb ? feelingVerbs.has(first.basicForm) && first.basicForm === stem + 'がる'
            : first.basicForm === stem + 'い') add('N4-16', ending.index, i);
        }
      }
    }
    const reru = reruStart(first);
    if (reru !== undefined && passiveAgent(tokens, i)) add('N4-118', reru, i);

    // The native analyzer joins polite requests into a single inflected
    // verb. An ordinary object followed by ください has no honorific stem.
    if (isVerb && first.basicForm && first.basicForm !== first.origin && /^お.*[^てで](?:ください|下さい)$/.test(first.origin)) {
      add('N4-65', 0, i);
    }
    let surface = '';
    for (let j = i; j < tokens.length && j <= i + 9; j++) {
      const last = tokens[j];
      if (boundary(last)) break;
      surface += last.origin;
      if (surface.length > 68) break;

      if (gapId && j > i && predicate(last) && /(?:ない|なかった|ません|ませんでした)$/.test(last.origin)) {
        if (gapId !== 'N5-28' || /[てで]い?(?:ない|なかった|ません|ませんでした)$/.test(last.origin)) {
          add(gapId, 0, j);
        }
        break;
      }
      if (isPredicate && first.origin.endsWith('ば') && j === i + 2 && last.origin === 'ほど'
          && first.basicForm && first.basicForm === tokens[i + 1].basicForm && predicate(tokens[i + 1])) {
        add('N3-7', first.origin.length - 1, j);
      }

      if (surface.length <= 18) {
        for (const rule of aligned.get(surface) ?? []) {
          if (rule.guard && !rule.guard(previous, first, tokens[j + 1])) continue;
          // A verb click should find 見る + ことができる although the useful
          // part to hide in a drill starts at こと, after the verb.
          add(rule.id, 0, j, rule.guard && predicate(previous) ? i - 1 : i);
        }
      }
      if (!isPredicate || j > i + 5 || surface.length > first.origin.length + 15) continue;
      for (const [id, pattern, kind] of endings) {
        if (!isVerb && kind !== 'both') continue;
        const match = pattern.exec(surface);
        if (!match || match.index <= 0 || match.index >= first.origin.length) continue;
        const lemma = first.basicForm ?? '';
        const stem = surface.slice(0, match.index);
        if (id === 'N5-44' && (isVerb || !lemma.endsWith('い') || first.origin === lemma)) continue;
        // Reject apparent たり in a stem such as わたり (わたる). Keep
        // questions such as 行ったらどうなる out of the suggestion pattern.
        if ((id === 'N4-87' || id === 'N4-88' || id === 'N5-64')
          && (!lemma || first.origin === lemma || lemma.startsWith(stem + match[0][0]))) continue;
        if (id === 'N4-88' && !endOfClause(tokens[j + 1])) continue;
        if (id === 'N3-98' && isVerb) continue;
        // 話そう is the volitional of 話す. Appearance would be 話しそう.
        if ((id === 'N4-81' || id === 'N4-82') && isVerb && stem + 'す' === lemma) continue;
        // Negative questions can also ask for a fact or a favor. Only label
        // an invitation when the verb or the surroundings make one plausible.
        if (id === 'N5-31' && (!/^(行く|いく|来る|くる|帰る|食べる|飲む|話す|会う|遊ぶ|歩く|見る|休む|始める)$/.test(lemma)
          && !tokens.slice(Math.max(0, i - 4), i).some(t => t.origin === '一緒'))) continue;
        if ((id === 'N5-66' || id === 'N4-94') && /^[てで](?:る|た|な)/.test(match[0])
          && (stem + 'てる' === lemma || stem + 'でる' === lemma || stem + 'つ' === lemma)) continue;
        // Avoid reading 捨てる / 捨てた as an abbreviated ている / ていた,
        // or 届く / ほどく as ておく. Require evidence of inflection.
        if (id === 'N5-66' || id === 'N4-94' || id === 'N4-100' || id === 'N4-93') {
          if (lemma === first.origin || (/^[とど]/.test(match[0]) && surface.slice(0, match.index + 1) + 'く' === lemma)) continue;
        }
        if (id === 'N5-70' && stem.endsWith('なく')) continue;
        // Require an inflection and an actual も. The longer permission
        // pattern てもいい wins in dialogue, but ても still gets highlighted
        // inside a learner's own example for that ending.
        if (id === 'N4-106') {
          if (!lemma || first.origin === lemma || (!isVerb && !stem.endsWith('く'))) continue;
          if (!includeNested && /^(?:良い|いい|いいです|よい|大丈夫|オーケー|OK|平気|よろしい|構わ|かまわ)/.test(tokens[j + 1]?.origin ?? '')) continue;
        }
        if (id === 'N4-103' && (!lemma || first.origin === lemma || tokens[j + 1]?.origin === 'こと')) continue;
        if (id === 'N3-126' && tokens[j + 1]?.origin === 'の') continue;
        // In 読みたい the み belongs to 読む. Keep that desire ending
        // distinct from a resemblance in 降るみたい or an attempt in 読んでみたい.
        if (id === 'N5-63' && stem.length > 1 && stem.endsWith('み') && stem.slice(0, -1) + 'む' !== lemma) continue;
        if (id === 'N4-81' && /^(?:に|な|も)$/.test(tokens[j + 1]?.origin ?? '')) continue;
        if (id === 'N4-50' && tokens[j + 1]?.origin === 'も') continue;
        add(id, match.index, j);
      }
    }
  }
  if (includeNested) return hits;
  // Longer variants subsume their shorter readings (ているところ > ている).
  // Only remove fully enclosed spans. Adjacent or intersecting constructions
  // like 食べてみて + てもいい can both be worth explaining.
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  let covered = -1;
  return hits.filter(hit => {
    if (hit.end <= covered) return false;
    covered = hit.end;
    return true;
  });
}

// In the notes for a particular ending, also mark the shorter form inside
// a longer construction. The dictionary normally shows just the longest one.
const endingLessons = new Map(Object.entries({
  'がる': 'N4-16', 'たがる': 'N4-86',
  'たら': 'N4-87', 'たり': 'N5-64', 'っぽい': 'N3-98',
  'ている': 'N5-66', 'てる': 'N5-66', 'てない': 'N5-66', 'てなかった': 'N5-66',
  'てから': 'N5-67', 'てください': 'N5-68', 'たことがある': 'N5-62',
  'てほしい': 'N4-92', 'ていく': 'N4-93', 'ていた': 'N4-94', 'てた': 'N4-94',
  'てくれる': 'N4-96', 'くれる': 'N4-96', 'いく': 'N4-93', 'てきた': 'N4-97', 'てみる': 'N4-98', 'てもらう': 'N4-99',
  'あげる': 'N4-91', 'くる': 'N4-97', 'みる': 'N4-98', 'もらう': 'N4-99', 'おく': 'N4-100', 'しまう': 'N4-101',
  'ておく': 'N4-100', 'てしまう': 'N4-101', 'てやる': 'N4-103', 'てよかった': 'N4-104', 'ても': 'N4-106'
}));

export function highlightGrammarEnding(term: string, tokens: readonly Token[], focus: Set<number>) {
  if (term === 'れる' || term === 'ちゃう' || term === 'ては') {
    tokens.forEach((token, i) => {
      if (boundary(token) || !predicate(token) || !token.basicForm || token.origin === token.basicForm) return;
      if (term === 'れる' && reruStart(token) !== undefined) focus.add(i);
      if (term === 'ちゃう' && verb(token) && /[ちじ]ゃ(?:う|った|って|おう|います|いました|わない)$/.test(token.origin)) focus.add(i);
      if (term === 'ては' && /[てで]$/.test(token.origin) && tokens[i + 1]?.origin === 'は' && !boundary(tokens[i + 1])) {
        focus.add(i);
        focus.add(i + 1);
      }
    });
    return;
  }
  if (term === 'られる') {
    // Mark the entire conjugated word, without choosing between passive,
    // potential and honorific. In 知られる, ら belongs to 知ら, unlike 見られる.
    tokens.forEach((token, i) => {
      if (!verb(token) || boundary(token) || !token.basicForm?.endsWith('る')) return;
      // Older saved analyses lack a conjugation class. Limit that fallback
      // to familiar spellings instead of guessing from a final vowel.
      const stem = token.basicForm.slice(0, -1);
      const takesRa = token.conjugatedType ? /^(?:一段|カ変)/.test(token.conjugatedType)
        : /^(?:食べ|見|着|寝|出|来|煮|居|似|起き|教え|考え|開け|信じ|借り)$/.test(stem);
      if (takesRa && token.origin.startsWith(stem)
          && /^られ(?:る|た|て|ない|なかった|なくて|ます|ました|ません(?:でした)?)$/.test(token.origin.slice(stem.length))) {
        focus.add(i);
      }
    });
    return;
  }
  const simple = term === 'ます' ? /(?:ます|ました|ません|ましょう)$/
    : term === 'ません' ? /ません(?:でした|か)?$/
    : term === 'ない' ? /(?:ない|なかった|なくて|なければ)$/
    : term === 'ぬ' ? /ぬ$/ : term === 'ず' ? /ず$/
    : term === 'たい' ? /た(?:い|くない|かった|くなかった|くて)$/
    : term === 'ちゃ' ? /[ちじ]ゃ$/
    : term === 'ば' ? /ば$/
    : term === 'た' ? /[ただ]$/ : term === 'て' ? /[てで]$/ : undefined;
  if (simple) {
    tokens.forEach((token, i) => {
      // 危なかった is the ordinary past of 危ない. Its ない belongs
      // to the adjective, unlike the negative in 危なくなかった.
      if (term === 'ない' && !verb(token) && !/くな(?:い|かった|くて|ければ)$/.test(token.origin)) return;
      if ((term === 'ぬ' || term === 'ず' || term === 'たい' || term === 'ちゃ') && !verb(token)) return;
      if (predicate(token) && token.basicForm && token.origin !== token.basicForm
          && !boundary(token) && simple.test(token.origin)) focus.add(i);
    });
    return;
  }
  const id = endingLessons.get(term);
  if (!id) return;
  const offsets = [0];
  for (const t of tokens) offsets.push(offsets[offsets.length - 1] + t.origin.length);
  for (const hit of findHits(tokens, offsets, true)) {
    if (id !== hit.id) continue;
    if (id === 'N5-66' || id === 'N4-94') {
      const surface = tokens.slice(hit.from, hit.to + 1).map(t => t.origin).join('');
      if (!surface.endsWith(term) && !surface.endsWith('で' + term.slice(1))) continue;
    }
    for (let j = hit.from; j <= hit.to; j++) focus.add(j);
  }
}

const indexes = new WeakMap<JpGrammarEntry[], Map<string, JpGrammarEntry>>();

/** Match the learner's tokens without changing segmentation, timing or click targets. */
export function matchGrammarInTokens(
  tokens: readonly Token[], entries: JpGrammarEntry[], term?: string,
): GrammarMatch[] {
  if (!entries.length || !tokens.length) return [];
  let clicked = -1;
  let sentence = '';
  const offsets = [0];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (term && (token.origin === term || token.basicForm === term)) {
      // The dictionary receives a word, not a position. Don't guess between repeats.
      if (clicked >= 0 || boundary(token)) return [];
      clicked = i;
    }
    sentence += token.origin;
    offsets.push(sentence.length);
  }
  if (term && clicked < 0) return [];

  let index = indexes.get(entries);
  if (!index) {
    index = new Map(entries.map(entry => [entry.id, entry]));
    indexes.set(entries, index);
  }
  const results: GrammarMatch[] = [];
  for (const hit of findHits(tokens, offsets)) {
    if (clicked >= 0 && (clicked < hit.from || clicked > hit.to)) continue;
    const entry = index.get(hit.id);
    if (!entry) continue;
    // A paste can contain multiple sentences. Save only the one being shown.
    const left = Math.max(sentence.lastIndexOf('\n', hit.start), sentence.lastIndexOf('。', hit.start),
      sentence.lastIndexOf('！', hit.start), sentence.lastIndexOf('？', hit.start)) + 1;
    const tail = sentence.slice(hit.end).search(/[\r\n。！？]/);
    const right = tail < 0 ? sentence.length : hit.end + tail + 1;
    const line = sentence.slice(left, right).trim();
    const leading = sentence.slice(left, right).length - sentence.slice(left, right).trimStart().length;
    results.push({entry, sentence: line, meaning: '', start: hit.start - left - leading, end: hit.end - left - leading});
  }
  return results;
}
