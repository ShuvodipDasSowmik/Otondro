"""Compares names written in Bangla or in Latin letters, where one name has many spellings (Rahima, Rohima, রহিমা)."""
import re
import unicodedata
from difflib import SequenceMatcher

# Bangla letter, then how we write it.
_LETTERS = {
    "ক": "k", "খ": "kh", "গ": "g", "ঘ": "gh", "ঙ": "ng", "চ": "ch", "ছ": "ch", "জ": "j", "ঝ": "jh", "ঞ": "n",
    "ট": "t", "ঠ": "th", "ড": "d", "ঢ": "dh", "ণ": "n", "ত": "t", "থ": "th", "দ": "d", "ধ": "dh", "ন": "n",
    "প": "p", "ফ": "ph", "ব": "b", "ভ": "bh", "ম": "m", "য": "j", "র": "r", "ল": "l", "শ": "sh", "ষ": "sh",
    "স": "s", "হ": "h", "ৎ": "t", "ং": "ng",
    "অ": "o", "আ": "a", "ই": "i", "ঈ": "i", "উ": "u", "ঊ": "u", "ঋ": "ri", "এ": "e", "ঐ": "oi", "ও": "o", "ঔ": "ou",
    "\u09be": "a", "\u09bf": "i", "\u09c0": "i", "\u09c1": "u", "\u09c2": "u", "\u09c3": "ri", "\u09c7": "e",
    "\u09c8": "oi", "\u09cb": "o", "\u09cc": "ou",  # vowel signs: a i i u u ri e oi o ou
}
_DOT = "\u09bc"  # a dot below turns three letters into others
_WITH_DOT = {"ড": "r", "ঢ": "rh", "য": "y"}
_CONSONANT = "[ক-হ]" + _DOT + "?"

# Spellings that sound the same. Applied in this order.
_SOUNDS = [(r"chh", "c"), (r"ch", "c"), (r"kh", "k"), (r"gh", "g"), (r"th", "t"), (r"dh", "d"), (r"ph|f|v|bh", "b"),
           (r"p(?=h)", "b"), (r"sh", "s"), (r"jh|z", "j"), (r"q|ck", "k"), (r"x", "ks"), (r"w", "u"),
           (r"h$", ""), (r"(.)\1+", r"\1")]
_TITLES = {"md", "mohammad", "mohammed", "muhammad", "mohammod", "mst", "mosammat", "mr", "mrs", "ms", "dr", "haji",
           "late"}
SAME_WORD = 0.8


def _to_latin(text: str) -> str:
    """Rough Latin letters for Bangla script. Everything else stays as it is, except signs that have no sound."""
    text = unicodedata.normalize("NFC", text)
    # Two consonants in a row have an unwritten "o" between them: জহির is johir.
    text = re.sub(f"({_CONSONANT})(?={_CONSONANT})", r"\1o", text)
    for letter, sound in _WITH_DOT.items():
        text = text.replace(letter + _DOT, sound)
    return "".join(_LETTERS.get(c, c) for c in text if c.isascii() or c in _LETTERS)


def _words(name: str) -> list[str]:
    words = re.findall(r"[a-z]+", _to_latin(name).lower())
    return [w for w in words if len(w) > 1 and w not in _TITLES]


def _sound(word: str) -> str:
    for pattern, sound in _SOUNDS:
        word = re.sub(pattern, sound, word)
    # Vowels are where spellings differ most, so only the first letter keeps its vowel.
    return word[0] + re.sub(r"[aeiouy]", "", word[1:])


def _word_similarity(a: str, b: str) -> float:
    sound_a, sound_b = _sound(a), _sound(b)
    if sound_a == sound_b and len(sound_a) > 1:
        return 1.0
    spelling = SequenceMatcher(None, a, b).ratio()
    return (spelling + SequenceMatcher(None, sound_a, sound_b).ratio()) / 2


def same_name(a: str, b: str) -> float:
    """Share of the longer name's words that the other name has too, from 0 to 1."""
    first, second = sorted((_words(a), _words(b)), key=len)
    if not first:
        return 0.0
    left, matched = list(second), 0
    for word in first:
        best = max(left, key=lambda w: _word_similarity(word, w), default=None)
        if best and _word_similarity(word, best) >= SAME_WORD:
            left.remove(best)
            matched += 1
    return matched / len(second)
