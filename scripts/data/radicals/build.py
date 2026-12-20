"""Build the offline Han index using only Python's standard library. See docs/RADICAL_DATA.md."""

import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import tarfile
from urllib.request import urlopen
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[3]
OUTPUT = ROOT / "renderer/public/study-data/miteiru-radicals"
UCD = "https://www.unicode.org/Public/17.0.0/ucd/"
OPENCC = "https://raw.githubusercontent.com/BYVoid/OpenCC/907bfcbbd3aae86ff04bc8eaca67c8af03108ddf/data/dictionary/"
SOURCES = {
    "Unihan.zip": (UCD + "Unihan.zip", "f7a48b2b545acfaa77b2d607ae28747404ce02baefee16396c5d2d7a8ef34b5e"),
    "Unihan-15.1.zip": ("https://www.unicode.org/Public/15.1.0/ucd/Unihan.zip",
                        "a0226610e324bcf784ac380e11f4cbf533ee1e6b3d028b0991bf8c0dc3f85853"),
    "CJKRadicals.txt": (UCD + "CJKRadicals.txt", "826f83be25cd18fb8a5015a514704504e1982e840ea14d058bf583e1cc620c83"),
    "IDS_16.TXT": ("https://www.babelstone.co.uk/CJK/IDS_16.TXT",
                   "e8a8c3a16192c75ba677efd12481ee0994bfb5f8d8c84acb349fad03d411cc24"),
    "shuowen.tgz": ("https://codeload.github.com/shuowenjiezi/shuowen/tar.gz/6553a350763ce4feca2c5d1cc2cad7e594dc2975",
                    "5e889134c91ffc7881af01202a975ae26cf26cf69befd5cc171cfcf82aa4011c"),
    "JPVariants.txt": (OPENCC + "JPVariants.txt", "aef8a9d03ada7cd786a5ecf71ebfebb3e34d0520b60c072b2d5ed4564682a5a2"),
    "JPShinjitaiCharacters.txt": (OPENCC + "JPShinjitaiCharacters.txt",
                                  "243215a72d888d3ec940577bed3ef6e4ecd3e1aa5258efa2a32ca78a32038298"),
    "HKVariants.txt": (OPENCC + "HKVariants.txt", "a5ea8ec2061f066bc7c2b4679ea32efb8e169b9b0ce3fb8d0ce6caed65d7df4f"),
    "TWVariants.txt": (OPENCC + "TWVariants.txt", "89473e96e3f61e9bd3f2e303b9d88ac9caa61effb1faadcef94ff5e65b8ed54b"),
    "rime-char": ("https://raw.githubusercontent.com/rime/rime-cantonese/259f0e48bba840c3a2e0d117539e96937f3d89bc/"
                  "jyut6ping3.chars.dict.yaml", "9b053a594c80eae76545bcdd83239884a49b1ba48b89ca0ab9e8daac79f33013"),
}


def inputs(cache, offline):
    cache.mkdir(parents=True, exist_ok=True)
    for name, (url, checksum) in SOURCES.items():
        target = cache / name
        if not target.exists() and not offline:
            with urlopen(url, timeout=60) as response:
                raw = response.read()
            if hashlib.sha256(raw).hexdigest() != checksum:
                raise ValueError(f"{url} changed. Review the upstream data before updating the pin.")
            target.write_bytes(raw)
        if hashlib.sha256(target.read_bytes()).hexdigest() != checksum:
            raise ValueError(f"Incorrect checksum for {target}")


def compact(*fields):
    row = list(fields)
    while row and row[-1] == "":
        row.pop()
    return row


def radical_heads(cache):
    heads = {}
    for line in (cache / "CJKRadicals.txt").read_text(encoding="utf-8").splitlines():
        if line and not line.startswith("#") and "'" not in line:
            n, _, code = line.split(";")
            heads[n] = chr(int(code, 16))
    if len(heads) != 214:
        raise ValueError("The radical table must contain all 214 canonical forms")
    return heads


def unihan(cache):
    keep = {"kRSUnicode", "kTotalStrokes", "kMandarin", "kCantonese", "kJapanese", "kDefinition",
            "kTraditionalVariant", "kSimplifiedVariant", "kCompatibilityVariant", "kZVariant",
            "kJoyoKanji", "kJinmeiyoKanji", "kIRG_HSource", "kJIS0213", "kIICore", "kGradeLevel"}
    chars = defaultdict(dict)
    with ZipFile(cache / "Unihan.zip") as archive:
        for name in archive.namelist():
            for line in archive.read(name).decode().splitlines():
                if line.startswith("U+"):
                    code, field, value = line.split("\t")
                    if field in keep:
                        chars[chr(int(code[2:], 16))][field] = value
    return dict(chars)


def jyutping(cache, chars, spoken):
    # A single Unihan reading can be a literary reading of a colloquial word.
    # Keep it available alongside CanCLID's principal readings, with selected
    # spoken Hong Kong examples first. Do not infer readings from another glyph.
    readings = defaultdict(dict)
    for line in (cache / "rime-char").read_text(encoding="utf-8").splitlines():
        if "\t" in line:
            c, reading, *weight = line.split("\t")
            if c in chars and re.fullmatch("[a-z]+[1-6]", reading):
                readings[c][reading] = int(weight[0][:-1]) if weight else 100
    for c, choices in readings.items():
        existing = chars[c].get("kCantonese", "").split()
        selected = spoken.get(c, "").split()
        if not set(selected) <= set(choices) | set(existing):
            raise ValueError(f"Unsupported spoken reading for {c}")
        primary = [value for value in choices if choices[value] == 100]
        alternate = [value for value in choices if choices[value] == 5]
        ranked = selected + existing + primary + alternate
        if ranked:
            chars[c]["kCantonese"] = " ".join(dict.fromkeys(ranked))


def familiar(cache, chars):
    # kFrequency was retired in Unicode 16. Use the final public version only
    # to order suggestions, never as a current proficiency or frequency label.
    frequency = {}
    with ZipFile(cache / "Unihan-15.1.zip") as archive:
        for line in archive.read("Unihan_DictionaryLikeData.txt").decode().splitlines():
            if "\tkFrequency\t" in line:
                code, _, value = line.split("\t")
                frequency[chr(int(code[2:], 16))] = int(value)
    levels = {c: int(row["kGradeLevel"]) for c, row in chars.items() if "kGradeLevel" in row}
    joyo = sorted(c for c, row in chars.items() if row.get("kJoyoKanji") == "2010")

    def ordered(scores):
        return "".join(sorted(scores, key=lambda c: (scores[c], c)))

    return {"zh": ordered(frequency), "yue": ordered(levels), "ja": "".join(joyo)}


def script_links(cache, chars):
    # Direct neighbours only. A spelling can represent several different words.
    links, older = defaultdict(set), defaultdict(set)
    scripts = {"traditionalOnly": set(), "simplifiedOnly": set(), "japaneseForms": set()}
    japanese = defaultdict(set)

    def pair(a, b):
        if a != b and a in chars and b in chars:
            links[a].add(b)
            links[b].add(a)

    for c, fields in chars.items():
        # A compatibility code point should lead to the unified spelling. Do
        # not clutter families under unified spellings with identical glyphs.
        if "kCompatibilityVariant" in fields:
            links[c].add(chr(int(fields["kCompatibilityVariant"][2:], 16)))
        for field in ("kTraditionalVariant", "kSimplifiedVariant", "kZVariant", "kJinmeiyoKanji", "kJoyoKanji"):
            for item in re.findall(r"U\+([0-9A-F]+)", fields.get(field, "")):
                other = chr(int(item, 16))
                pair(c, other)
                if field == "kTraditionalVariant":
                    older[c].add(other)
                if c != other and fields[field] == f"U+{ord(other):04X}":
                    if field == "kSimplifiedVariant" and "kTraditionalVariant" not in fields:
                        scripts["traditionalOnly"].add(c)
                    if field == "kTraditionalVariant" and "kSimplifiedVariant" not in fields:
                        scripts["simplifiedOnly"].add(c)
    for name in ("JPVariants", "JPShinjitaiCharacters", "HKVariants", "TWVariants"):
        for line in (cache / (name + ".txt")).read_text(encoding="utf-8").splitlines():
            if not line or line.startswith("#"):
                continue
            key, alternatives = line.split("\t")
            for alternative in alternatives.split():
                pair(key, alternative)
                if name == "JPVariants":
                    older[alternative].add(key)
                    japanese[alternative].add(key)
                if name == "JPShinjitaiCharacters":
                    older[key].add(alternative)
                    japanese[key].add(alternative)
    unique = {c: next(iter(s)) for c, s in older.items() if len(s) == 1 and c not in s}
    ambiguous = {c for c, s in older.items() if len(s) > 1}
    scripts["japaneseForms"] = {c for c, s in japanese.items() if len(s) == 1 and c not in s}
    return links, unique, ambiguous, scripts


def make_index(chars, links):
    entries, alternates = {}, {}
    for c, row in chars.items():
        # A trailing apostrophe identifies a regional form of the same radical.
        numbers = list(dict.fromkeys(int(re.match("[0-9]+", value)[0]) for value in row["kRSUnicode"].split()))
        entries[c] = compact(numbers[0], int(row["kTotalStrokes"]), "".join(sorted(links.get(c, ()))),
                             row.get("kMandarin", ""), row.get("kCantonese", ""), row.get("kDefinition", ""),
                             row.get("kJapanese", ""))
        if len(numbers) > 1:
            alternates[c] = numbers[1:]
    return entries, alternates


ARITY = {**dict.fromkeys("⿰⿱⿴⿵⿶⿷⿸⿹⿺⿻⿼⿽", 2), "⿲": 3, "⿳": 3, "⿾": 1, "⿿": 1}
REGIONS = {"ja": "J", "yue": "H", "zhHant": "T"}
# Reviewed, fully encoded substitutions from section 6 of IDS_16.TXT.
# Others, including many explicitly unknown shapes, remain unexpanded.
FRAGMENTS = {"{11}": "⿰⿱丶㇀⿱丶丶", "{22}": "⿺㇉一", "{42}": "彐", "{43}": "⺕",
             "{44}": "⿱十冖", "{46}": "⿻日乚", "{82}": "⿱𦘒一", "{83}": "⿳亠丷冖",
             "{86}": "⿲丶丶丶", "{87}": "⿳亠口冖", "{88}": "⿵𠆢一", "{93}": "⿻昌乚",
             "{95}": "⿻尸一", "{98}": "⿻一曲", "{110}": "冂"}


def exact_ids(c, ids):
    if "{" in ids:
        ids = re.sub(r"\{\d+\}", lambda m: FRAGMENTS.get(m[0], m[0]), ids)
    if not ids or ids[0] not in ARITY or c in ids or any(x in ids for x in "？{}〾㇯"):
        return ""
    slots = 1
    for component in ids:
        if not slots:
            raise ValueError(f"Trailing components in IDS for {c}: {ids}")
        slots += ARITY.get(component, 0) - 1
    if slots:
        raise ValueError(f"Truncated IDS for {c}: {ids}")
    return ids


def glyphs(cache):
    base = {}
    overrides = {lang: {} for lang in REGIONS}
    for line in (cache / "IDS_16.TXT").read_text(encoding="utf-8-sig").splitlines():
        if not line.startswith("U+"):
            continue
        _, c, *columns = line.split("\t")
        official = {}
        for column in columns:
            item = re.fullmatch(r"\^(.+)\$\((.+)\)", column)
            if not item:
                continue
            # [J] is a component-only glyph, X an alternative IDS, Z a conjectural form.
            for source in re.sub(r"\[.+?\]|[XZ]", "", item[2]):
                official.setdefault(source, item[1])
        if not official:
            continue
        default = exact_ids(c, official.get("G", next(iter(official.values()))))
        if default:
            base[c] = default
        for lang, region in REGIONS.items():
            if region in official:
                local = exact_ids(c, official[region])
                if local != default:
                    overrides[lang][c] = local
    return base, overrides


def historical_entries(cache):
    # Quote an explicit formation clause in the received text. Exclude later
    # commentaries and the generic "all members of this group follow X" sentence.
    accounts, variants = defaultdict(list), defaultdict(list)
    with tarfile.open(cache / "shuowen.tgz") as archive:
        for entry in archive:
            if entry.isfile() and "/data/" in entry.name and entry.name.endswith(".json"):
                record = json.load(archive.extractfile(entry))
                headword = record["wordhead"]
                accounts[headword].append(record)
                for variant in record["variants"]:
                    first, stop, _ = variant["explanation"].partition("。")
                    if stop and headword in first and len(first) <= 24:
                        variants[variant["wordhead"]].append([headword, record["id"], first + stop, "", ""])
    valid = re.compile(r"[㐀-䶿一-鿿\U00020000-\U0003347f。，、：]+")
    result = {}
    for c, records in accounts.items():
        if len(records) != 1 or len(c) != 1:
            continue
        text = records[0]["explanation"]
        part = re.search(r"(?:^|[。；，：])((?:从|象)[^。；]{1,26}。(?:象形。)?)", text)
        if not part:
            continue
        quote = part[1]
        if "凡" in quote or not valid.fullmatch(quote):
            continue
        roles = re.fullmatch(r"从(.)[、，]?(.)聲。", quote)
        semantic, phonetic = roles.groups() if roles else ("", "")
        result[c] = [c, records[0]["id"], quote, semantic, phonetic]
    # A variant can have its own explicit description, e.g. 明 under 朙.
    # Link to the source headword and never copy the headword's sound label.
    named_variants = {c: v[0] for c, v in variants.items()
                      if len(v) == 1 and c not in accounts and valid.fullmatch(v[0][2])}
    return result, named_variants


# Positional forms count only in a specific historical comparison. For instance,
# 阝 is never globally mapped to either 阜 or 邑, and 月 is never globally 肉.
FORM_OF = {"氵": "水", "氺": "水", "亻": "人", "忄": "心", "㣺": "心", "扌": "手",
           "灬": "火", "艹": "艸", "辶": "辵", "礻": "示", "衤": "衣", "刂": "刀",
           "犭": "犬", "牜": "牛", "訁": "言", "讠": "言", "飠": "食", "饣": "食",
           "釒": "金", "钅": "金", "糹": "糸", "纟": "糸", "攵": "攴", "罒": "网",
           "𤣩": "玉", "𥫗": "竹", "⺼": "肉", "爫": "爪", "⻊": "足", "⻗": "雨"}


def align_roles(ids, source, radical):
    if len(ids) != 3 or ARITY.get(ids[0]) != 2 or not source[3]:
        return None
    _, _, _, meaning, sound = source
    for i, j in ((1, 2), (2, 1)):
        a, b = ids[i], ids[j]
        # A simplification can replace a historical phonetic with a visually
        # related but differently pronounced component, e.g. 賣 in 讀 vs 売 in 読.
        if a == b or b != sound:
            continue
        expanded = FORM_OF.get(a, a)
        if a == "阝" and ids[0] == "⿰":
            expanded = "𨸏" if i == 1 else "邑"
        if a == "月" and radical == "肉":
            expanded = "肉"
        if meaning in (a, expanded):
            return (a, b)
    return None


def structures(chars, base, older, ambiguous, radicals, entries, accounts, variants):
    rows, history = {}, {}
    for c in chars:
        ids = base.get(c, "")
        # 听, for example, also existed before it was used to write 聽.
        # Don't attach the older word's analysis to the modern merged form.
        source = None
        if c not in ambiguous:
            source = accounts.get(older.get(c, c))
            if not source and c in variants and variants[c][0] in chars:
                source = variants[c]
        if source:
            history[c] = source
            pair = align_roles(ids, source, radicals[str(entries[c][0])])
            if pair:
                rows[c] = [ids, *pair, "pictophonetic"]
                continue
            if c == source[0] and re.search(r"(?:^|。)象(?:.{0,12}之)?形。$", source[2]):
                rows[c] = [ids, "", "", "pictographic"]
                continue
        if ids:
            rows[c] = [ids]
    return rows, history


def add_tips(chars, rows, reviewed):
    for c, pair in reviewed["soundPairs"].items():
        ids = rows[c][0]
        if ids[1:] != pair or len(pair) != 2 or len(rows[c]) > 1:
            raise ValueError(f"Check the modern sound pair for {c}")
        rows[c] = [ids, *pair, "pictophonetic"]
    for c, tip in reviewed["tips"].items():
        if c not in chars or not tip or len(tip) > 120:
            raise ValueError(f"Check the recognition tip for {c}")
        row = rows.get(c, [])
        rows[c] = row + [""] * (4 - len(row)) + [tip]


def unique_fields(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate key in reviewed.json")
    return result


def common_keys(chars, links, base, overrides, history):
    # Keep the component tree and linked spellings navigable without loading the
    # rare tier. Include every Hong Kong entry and every attested Jyutping reading.
    core_fields = {"kCantonese", "kIRG_HSource", "kJoyoKanji", "kJinmeiyoKanji", "kJIS0213", "kIICore"}
    common = {c for c, fields in chars.items() if ord(c) <= 0xFFFF or not core_fields.isdisjoint(fields)}
    remaining = list(common)
    while remaining:
        c = remaining.pop()
        candidates = set(base.get(c, "")) | links.get(c, set())
        for region in overrides.values():
            candidates.update(region.get(c, ""))
        if c in history:
            headword, _, _, meaning, sound = history[c]
            candidates.update((headword, meaning, sound))
        for child in candidates:
            if child in chars and child not in common:
                common.add(child)
                remaining.append(child)
    return common


def serialize(value):
    return (json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n").encode()


def build(cache, check):
    radicals, chars = radical_heads(cache), unihan(cache)
    reviewed = json.loads(Path(__file__).with_name("reviewed.json").read_text(encoding="utf-8"),
                          object_pairs_hook=unique_fields)
    jyutping(cache, chars, reviewed["spokenReadings"])
    links, older, ambiguous, scripts = script_links(cache, chars)
    lists = familiar(cache, chars)
    entries, alternates = make_index(chars, links)
    base, overrides = glyphs(cache)
    rows, history = structures(chars, base, older, ambiguous, radicals, entries, *historical_entries(cache))
    add_tips(chars, rows, reviewed)
    common = common_keys(chars, links, base, overrides, history)
    for prefix, keys in (("", common), ("rare-", set(chars) - common)):
        ordered = sorted(keys)

        def subset(table):
            return {c: table[c] for c in ordered if c in table}

        index = {"version": 1, "radicals": radicals, "characters": subset(entries),
                 "scripts": {key: "".join(sorted(values & keys)) for key, values in scripts.items()},
                 "alternateRadicals": subset(alternates)}
        if not prefix:
            index["familiar"] = lists
        structure = {"version": 1, "characters": subset(rows),
                     "overrides": {lang: subset(region) for lang, region in overrides.items()},
                     "historical": subset(history)}
        for suffix, contents in (("index.json", index), ("structures.json", structure)):
            target = OUTPUT / (prefix + suffix)
            raw = serialize(contents)
            if check:
                if target.read_bytes().replace(b"\r\n", b"\n") != raw:
                    raise ValueError(f"{target} is out of date")
            else:
                OUTPUT.mkdir(parents=True, exist_ok=True)
                target.write_bytes(raw)
            print(target.name, len(contents["characters"]), "records,", len(raw), "bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=ROOT / "dist/radical-work/data")
    parser.add_argument("--offline", action="store_true", help="Read all pinned sources from the cache.")
    parser.add_argument("--check", action="store_true", help="Verify output bytes without modifying files.")
    args = parser.parse_args()
    inputs(args.cache, args.offline)
    build(args.cache, args.check)
