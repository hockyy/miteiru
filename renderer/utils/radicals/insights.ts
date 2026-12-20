export interface RadicalInsight {
  kind: 'history' | 'shape' | 'sound';
  text: string;
  compare: string[];
  source: string;
}

function insight(
  kind: RadicalInsight['kind'],
  text: string,
  compare: string,
  source: string,
): RadicalInsight {
  return {kind, text, compare: [...compare], source};
}

// Original beginner notes corroborated against the CUHK Multi-function Chinese Character
// Database, Shuowen.org (Shuowen Jiezi), and the Unicode Unihan Database.
export const radicalInsights: Readonly<Record<string, RadicalInsight>> = {
  // Graphical contrasts and easy confusions
  '陽': insight(
    'shape',
    'In 陽, the 阝 on the left stands for a hill, 阜. Picture the sunny side of a hill and compare 陰, the shady side.',
    '陰都院防',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E9%99%BD',
  ),
  '都': insight(
    'shape',
    'The 阝 on the right represents 邑, a settlement. Look for it in 郵 too. On the left of 陽, the same shape stands for a hill.',
    '部郵鄰陽',
    'https://www.shuowen.org/view/3989',
  ),
  '肝': insight(
    'shape',
    '肝 means liver. Here 月 is the side form of 肉, flesh, and 干 gives a sound clue. In 明 the same outline is a moon.',
    '肥背明月',
    'https://www.shuowen.org/view/2598',
  ),
  '冷': insight(
    'shape',
    'Count the dots on the left. The two in 冷 form the ice radical 冫. Add a third and you have the water component 氵 in 清.',
    '冰河清令',
    'https://www.shuowen.org/view/7481',
  ),
  '决': insight(
    'shape',
    'Compare 决 with 決. Simplified Chinese uses two marks on the left. Traditional Chinese and Japanese use three. The right side stays the same.',
    '決冲况冷',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=51B3',
  ),
  '神': insight(
    'shape',
    'Look for the short mark on the right of 礻. This is the side form of 示, often seen in words about rites. Clothing 衤 has an extra stroke.',
    '福社補被',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E7%A5%9E',
  ),
  '補': insight(
    'shape',
    'In 補, the clothing radical 衤 recalls mending a garment. Find the extra stroke that sets it apart from 礻 in 神.',
    '被初神福',
    'https://www.shuowen.org/view/5316',
  ),
  '理': insight(
    'shape',
    'The left of 理 looks like 王. Here it is the jade radical 玉 in its narrow form. Check for the same shape in 珍 and 現.',
    '珍玉王現',
    'https://www.shuowen.org/view/147',
  ),
  '教': insight(
    'shape',
    'On the right of 教, the short slant and small bar at the top belong to 攵. Look for this form of 攴 in 改 and 故 too.',
    '改故文學',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E6%95%99',
  ),
  '待': insight(
    'shape',
    'Compare 待 and 侍. Both contain 寺. The left of 待 has two short slanting strokes in 彳. The person in 侍 has just one.',
    '侍從休寺',
    'https://www.shuowen.org/view/1244',
  ),
  '未': insight(
    'shape',
    'In 未, “not yet”, the upper bar is the shorter one. In 末, “end”, the top bar sticks out farther on each side.',
    '末本木',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E6%9C%AA',
  ),
  '末': insight(
    'shape',
    'The long bar marks the tip of a tree, 木. Think of the end of a branch. In 本 a short stroke marks the root instead.',
    '本未木',
    'https://www.shuowen.org/view/3549',
  ),
  '己': insight(
    'shape',
    'Follow the left edge upward. In 己, “self”, the stroke stops low. In 已 it reaches partway up. In 巳 it closes the box.',
    '已巳改',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%B7%B1',
  ),
  '已': insight(
    'shape',
    'The left edge of 已, “already”, rises above the middle bar and stops short of the top. Compare open 己 and closed 巳.',
    '己巳',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%B7%B2',
  ),
  '辨': insight(
    'shape',
    'Read the middle first. 辨 means to distinguish. Speech 言 in 辯 suggests debate, 力 in 辦 goes with handling a task, and 瓜 in 瓣 helps you spot a petal.',
    '辯辦瓣',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E8%BE%A8',
  ),
  '广': insight(
    'shape',
    'The dot over the roof separates 广 from 厂. The word for “wide” is written 广 in simplified Chinese, 廣 in traditional Chinese and 広 in Japanese.',
    '廣広厂',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=5E7F',
  ),
  '厂': insight(
    'shape',
    'A flat roof with a sloping side is the cliff radical in 厚. On its own 厂 also writes the simplified form of 廠, “factory”.',
    '廠广廣',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%8E%82',
  ),
  '体': insight(
    'shape',
    'Find the short line at the base of 本. Cover it and 体, “body”, turns into 休, “rest”. Traditional Chinese writes 體 for “body”.',
    '體休本',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=4F53',
  ),
  '曰': insight(
    'shape',
    'Look at the proportions. 曰, “to say”, is usually wider and flatter than 日, “sun”. In many fonts its inner line also stops short.',
    '日書明',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E6%9B%B0',
  ),
  '入': insight(
    'shape',
    'In 入, “enter”, the stroke down to the right starts highest. In 人, “person”, follow the other stroke upward. The two strokes in 八 stay apart.',
    '人八込',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%85%A5',
  ),
  '士': insight(
    'shape',
    'Compare the widths of the two bars. 士 has the wider bar at the top. In 土, “earth”, the lower bar is wider.',
    '土売賣',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%A3%AB',
  ),
  '烏': insight(
    'shape',
    'Compare 烏, “crow”, with 鳥, “bird”. In 烏 the little horizontal stroke inside the bird’s head is missing. Look there first.',
    '鳥乌',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E7%83%8F',
  ),
  '冇': insight(
    'shape',
    'In Hong Kong Cantonese 有 means “have” and 冇 means “don’t have”. Imagine taking the two bars out of 有 and leaving the space empty.',
    '有無唔',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%86%87',
  ),

  // Historical analyses across traditional, simplified, Cantonese, and Japanese forms
  '休': insight(
    'history',
    'Early forms show a person by a tree. The left side 亻 is that person. The tree 木 is a handy reminder of a place to rest.',
    '体木人',
    'https://www.shuowen.org/view/3799',
  ),
  '北': insight(
    'history',
    'Early forms show two people back to back. Today 北 means “north”. You can still see it above the flesh component in 背, “back”.',
    '背从比',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%8C%97',
  ),
  '从': insight(
    'history',
    'The two people in 从 go back to early writing. Picture one following the other. Look for a pair of people in the traditional form 從 too.',
    '從北眾',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E4%BB%8E',
  ),
  '初': insight(
    'history',
    'The Shuowen connects 初 with cutting fabric to begin making clothes. 衤 gives you the cloth and 刀 gives you the knife.',
    '補被解',
    'https://www.shuowen.org/view/2742',
  ),
  '朋': insight(
    'history',
    'Early forms show two strings of cowrie shells. The modern outline looks like two moons. You’ll meet 朋 in 朋友, “friend”.',
    '友明買',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E6%9C%8B',
  ),
  '友': insight(
    'history',
    'Early writing depicted two hands together. Look for the hand shape 又 at the bottom of 友, the second character in 朋友, “friend”.',
    '朋取反',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%8F%8B',
  ),
  '明': insight(
    'history',
    'Today 明 pairs the sun 日 with the moon 月. An older variant 朙 puts the moon next to a window-like shape, 囧.',
    '朝日月',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E6%98%8E',
  ),
  '看': insight(
    'history',
    'A hand above an eye is the old explanation for 看, “look”. Trace the tilted hand first, then find the eye 目 below.',
    '相睇見',
    'https://www.shuowen.org/view/2166',
  ),
  '解': insight(
    'history',
    'In the Shuowen account of 解, a knife 刀 helps separate a horn 角 from an ox 牛. Think of taking something apart to explain it.',
    '初辨分',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E8%A7%A3',
  ),
  '聞': insight(
    'history',
    'The Shuowen links 耳, “ear”, to hearing and 門 to sound. Compare Mandarin 聞 wén and 問 wèn, both written with 門.',
    '問間門聽',
    'https://www.shuowen.org/view/7771',
  ),
  '間': insight(
    'history',
    'Look between the doors. The modern form 間 has 日 in the gap. Its relative 閒 has 月 there. Both shapes help you remember an interval.',
    '門問聞',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E9%96%93',
  ),
  '為': insight(
    'history',
    'Early forms show a hand above an elephant. That picture is much less obvious today. Compare the outline in 為 with the simplified form 为.',
    '友取動',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E7%82%BA',
  ),
  '降': insight(
    'history',
    'The left side is a hill, 阜. The two feet in early forms point down it, a clue to the sense “descend”. Find the same hill in 院.',
    '陽步涉',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E9%99%8D',
  ),
  '步': insight(
    'history',
    'Early forms picture one footprint ahead of another. Compare 步 with Japanese 歩. The extra short stroke is in the lower half.',
    '歩涉降',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E6%AD%A5',
  ),
  '聽': insight(
    'history',
    'Spot the ear 耳 on the left of 聽, “listen”. Japanese 聴 keeps that ear. Simplified Chinese uses a different shape, 听.',
    '听聞問',
    'https://www.shuowen.org/view/7765',
  ),
  '听': insight(
    'history',
    'Modern simplified Chinese uses 听 for 聽, “listen”. An older character written 听 had a different sense, so 斤 is a poor guide to tīng.',
    '聽聞斤',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%90%AC',
  ),
  '汉': insight(
    'history',
    'The water marks in 漢 go back to a river name. In 汉 the water stays while the right side becomes 又. Compare 權 and 权 for another example.',
    '漢权仅叹',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=6C49',
  ),
  '气': insight(
    'history',
    'The early form of 气 drew lines like rising vapour. Compare the lower part in traditional 氣 and Japanese 気. Both keep the same bent outer stroke.',
    '氣気米',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E6%B0%94',
  ),
  '医': insight(
    'history',
    'Find 医 inside the upper left of 醫, “medicine”. Japanese and simplified Chinese both use that part on its own for the modern character.',
    '醫矢体',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=533B',
  ),
  '书': insight(
    'history',
    'The traditional and Japanese spelling 書 shows a brush-like 聿 above a box. The simplified form 书 has just four strokes. Find the dot on the right.',
    '書曰者',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=4E66',
  ),
  '賣': insight(
    'history',
    'The Shuowen connects 賣, “sell”, with sending goods out. Look for 買, “buy”, underneath. Compare simplified 卖 and Japanese 売.',
    '買卖売',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E8%B3%A3',
  ),
  '働': insight(
    'history',
    'Japanese writers put a person 亻 beside 動, “move”, to write 働, “work”. Listen for はたら in 働く and ドウ in 労働.',
    '動休畑',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=50CD',
  ),
  '畑': insight(
    'history',
    'This character was made in Japan. Spot 火, “fire”, beside 田, “field”. 畑 is a field for crops such as vegetables. Read it はたけ.',
    '田火峠',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=7551',
  ),
  '峠': insight(
    'history',
    'Japanese writers brought together 山, 上 and 下 for a mountain pass. Picture the spot where your uphill walk becomes a downhill one. Read it とうげ.',
    '山上下畑',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=5CE0',
  ),
  '込': insight(
    'history',
    'In this Japanese character, 入, “enter”, sits inside the movement component 辶. Look for it in 入り込む, “go inside”.',
    '入働峠',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=8FBC',
  ),
  '駅': insight(
    'history',
    'Find the horse 馬 on the left. The older 驛 referred to a relay station. Japanese 駅 keeps the horse and shortens the right side to 尺.',
    '驛驿馬',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=99C5',
  ),
  '鉄': insight(
    'history',
    'Japanese 鉄 and simplified Chinese 铁 both have 失 on the right. Look at the metal component on the left to tell them apart. The older form is 鐵.',
    '鐵铁金',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=9244',
  ),
  '読': insight(
    'history',
    'Start with the speech component. Japanese 読 has 売 beside it. Traditional 讀 has 賣, and simplified 读 has 讠 beside 卖.',
    '讀读売',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=8AAD',
  ),
  '桜': insight(
    'history',
    'Japanese 桜 keeps the tree 木 of 櫻, “cherry tree”. Compare the three strokes above 女 with the two shells 貝 in the older form.',
    '櫻樱学',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=685C',
  ),
  '仏': insight(
    'history',
    'Japanese 仏 keeps the person 亻 from 佛, “Buddha”. The part on the right now looks like the katakana ム. Compare the same shape in 払.',
    '佛払広',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=4ECF',
  ),
  '睇': insight(
    'history',
    'In Hong Kong, 睇戲 means to watch a film. 睇 goes back a long way. The Shuowen already records a sense of glancing at something.',
    '看靚搵',
    'https://www.shuowen.org/view/2195',
  ),
  '靚': insight(
    'history',
    'In Hong Kong 靚 leng3 means “pretty” or “good-looking”. Compare the 青 and 見 in 靚 with the 青 and 目 in 睛, “eyeball”.',
    '青靜睇',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E9%9D%9A',
  ),
  '搵': insight(
    'history',
    'In Hong Kong Cantonese 搵 wan2 means to look for or find. Spot the hand 扌. Imagine reaching into a bag to look for your keys.',
    '睇冇喺',
    'https://www.shuowen.org/view/8039',
  ),
  '嘅': insight(
    'history',
    'Hong Kong Cantonese uses 嘅 ge3 in phrases like 我嘅書, “my book”. An older dictionary records the same character for the sound of a sigh.',
    '的既喺唔',
    'https://www.shuowen.org/view/924',
  ),
  '嚟': insight(
    'history',
    'In Hong Kong Cantonese 嚟 lai4 means “come”. The left side is 口. The right side 黎 is a sound clue. Compare 過嚟, “come over”.',
    '黎嘢啲喺',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%9A%9F',
  ),
  '嘢': insight(
    'history',
    'In Hong Kong Cantonese 嘢 je5 means “thing” or “stuff”. Look for the mouth 口 beside 野. In 食嘢 the two characters together mean “eat”.',
    '野嚟啲唔',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%98%A2',
  ),

  // Sound families with cross-language phonetic variation
  '青': insight(
    'sound',
    'In Mandarin, listen for the changing tone in 清 qīng, 情 qíng and 請 qǐng. In Japanese, 清 is read せい in 清潔 (せいけつ, cleanliness) and 情 is read じょう in 感情 (かんじょう, emotion).',
    '清情請精',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E9%9D%92',
  ),
  '包': insight(
    'sound',
    'Listen to 飽 bǎo, 跑 pǎo and 抱 bào in Mandarin. All three keep the vowel of 包 bāo. The left side helps tell their meanings apart.',
    '飽跑抱砲',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=5305',
  ),
  '方': insight(
    'sound',
    'Mandarin 方 fāng, 房 fáng, 訪 fǎng and 放 fàng give you all four tones. Find 方 in each character as you say them aloud.',
    '防房訪放',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=65B9',
  ),
  '工': insight(
    'sound',
    'Compare 功 gōng and 紅 hóng in Mandarin. 江 is jiāng in Mandarin, yet its Cantonese reading gong1 still sounds just like 工 gong1.',
    '功紅江空',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%B7%A5',
  ),
  '可': insight(
    'sound',
    'Listen for the Japanese reading カ in 河, 歌 and 何. They share 可, though it sits in a different place in each character.',
    '河歌何哥',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=53EF',
  ),
  '反': insight(
    'sound',
    'In Mandarin, compare 反 fǎn, 返 fǎn and 飯 fàn. 板 bǎn keeps the same vowel but starts with a different consonant.',
    '返飯販板',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=53CD',
  ),
  '門': insight(
    'sound',
    'In Cantonese, say 門 mun4, 問 man6 and 聞 man4. Listen for the initial m. Mandarin 問 wèn and 聞 wén sound close to each other too.',
    '問聞悶门',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E9%96%80',
  ),
  '各': insight(
    'sound',
    'Look for 各 in 格 gé, 客 kè and 路 lù. The first two sound fairly close in Mandarin. 路 shows how far an old sound clue can drift.',
    '客格路略',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%90%84',
  ),
  '白': insight(
    'sound',
    'In Cantonese, listen to the short final k in 白 baak6, 百 baak3 and 拍 paak3. Compare Japanese ハク in 白 and 拍.',
    '百拍伯',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=767D',
  ),
  '分': insight(
    'sound',
    'Mandarin 分 fēn, 粉 fěn and 份 fèn are a useful tone drill. Look to the left of 分 for the rice in 粉 and the person in 份.',
    '粉份盆貧',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=5206',
  ),
  '半': insight(
    'sound',
    'In Mandarin 半 bàn and 伴 bàn sound alike. 判 pàn starts with a puff of air. Look for 半 on the left of the knife in 判.',
    '伴判畔',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=534A',
  ),
  '古': insight(
    'sound',
    'Compare Japanese コ in 古, 故 and 枯. The Cantonese readings of 枯 fu1 and 苦 fu2 give you a second pair to practise.',
    '故枯苦胡',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=53E4',
  ),
  '丁': insight(
    'sound',
    'Mandarin 丁 dīng, 頂 dǐng and 訂 dìng make a three-tone set. Find the shape 丁 above, beside or inside the other parts.',
    '頂訂盯打',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=4E01',
  ),
  '羊': insight(
    'sound',
    'In Mandarin, compare 羊 yáng with 洋 yáng and 養 yǎng. Then listen for a different beginning in 祥 xiáng and 詳 xiáng.',
    '洋養詳祥',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=7F8A',
  ),
  '皮': insight(
    'sound',
    'Compare Mandarin 皮 pí and 疲 pí with 波 bō and 破 pò. In Japanese you can hear ヒ in 皮 and 疲, and ハ in 波 and 破.',
    '疲被波破',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=76AE',
  ),
  '令': insight(
    'sound',
    'Mandarin 令 lìng, 零 líng and 領 lǐng share the same ending. Listen for a different vowel in 冷 lěng, “cold”.',
    '零領鈴冷',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=4EE4',
  ),
  '主': insight(
    'sound',
    'In Mandarin, say 住, 注, 駐 and 柱 aloud. Each can be read zhù. The part beside 主 helps you tell the four characters apart.',
    '住注駐柱',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=4E3B',
  ),
  '兆': insight(
    'sound',
    'Compare Mandarin 挑 tiāo with 跳 tiào. Then try 逃 táo and 桃 táo. Follow 兆 from one character to the next as you say them.',
    '挑跳逃桃',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=5146',
  ),
  '寺': insight(
    'sound',
    'Japanese 時 and 持 share the reading ジ. Compare 待 タイ and 特 トク. All four have 寺 on the right, with several possible sounds.',
    '時持待特',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%AF%BA',
  ),
  '每': insight(
    'sound',
    'In Cantonese, compare 梅 mui4, “plum”, and 海 hoi2, “sea”. Their shared 每 is easier to spot by eye than to hear in those readings.',
    '梅海悔敏',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E6%AF%8F',
  ),
  '唔': insight(
    'sound',
    'In Hong Kong Cantonese 唔 is a whole syllable, m4. Keep your lips closed to say it. Find the mouth 口 beside 吾 in 唔知, “don’t know”.',
    '吾冇喺嘅',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%94%94',
  ),
  '啲': insight(
    'sound',
    'In Cantonese, say 啲 di1 and 的 dik1. Listen for the final k in 的. In 啲水, “some water”, the first syllable ends on a vowel.',
    '的嘅唔喺',
    'https://humanum.arts.cuhk.edu.hk/Lexis/lexi-mf/search.php?word=%E5%95%B2',
  ),
  '喺': insight(
    'sound',
    'Compare 喺 hai2 in 喺屋企, “at home”, with 係 hai6 in 係我, “it’s me”. The extra 口 goes with the change in tone and meaning.',
    '係在嘅啲',
    'https://www.unicode.org/cgi-bin/GetUnihanData.pl?codepoint=55BA',
  ),
};
