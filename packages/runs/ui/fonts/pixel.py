"""Draws Coppicer Pixel, the typeface of the Moon: python pixel.py (needs fontTools).

Every letter is a small picture: "#" is a pixel, "/" begins the next row, and the seventh row stands on the line.
At a font size of 10, 20 or 30 px a pixel of a letter is 1, 2 or 3 px big, and then the edges are sharp.
"""

import unicodedata
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

DOT = 100
LETTERS = {
    "A": ".###./#...#/#...#/#####/#...#/#...#/#...#", "B": "####./#...#/#...#/####./#...#/#...#/####.", "C": ".###./#...#/#..../#..../#..../#...#/.###.",
    "D": "####./#...#/#...#/#...#/#...#/#...#/####.", "E": "####/#.../#.../###./#.../#.../####", "F": "####/#.../#.../###./#.../#.../#...",
    "G": ".###./#...#/#..../#.###/#...#/#...#/.###.", "H": "#...#/#...#/#...#/#####/#...#/#...#/#...#", "I": "###/.#./.#./.#./.#./.#./###",
    "J": "...#/...#/...#/...#/#..#/#..#/.##.", "K": "#...#/#..#./#.#../##.../#.#../#..#./#...#", "L": "#.../#.../#.../#.../#.../#.../####",
    "M": "#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#", "N": "#...#/##..#/##..#/#.#.#/#..##/#..##/#...#", "O": ".###./#...#/#...#/#...#/#...#/#...#/.###.",
    "P": "####./#...#/#...#/####./#..../#..../#....", "Q": ".###./#...#/#...#/#...#/#.#.#/#..#./.##.#", "R": "####./#...#/#...#/####./#.#../#..#./#...#",
    "S": ".####/#..../#..../.###./....#/....#/####.", "T": "#####/..#../..#../..#../..#../..#../..#..", "U": "#...#/#...#/#...#/#...#/#...#/#...#/.###.",
    "V": "#...#/#...#/#...#/#...#/.#.#./.#.#./..#..", "W": "#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#", "X": "#...#/#...#/.#.#./..#../.#.#./#...#/#...#",
    "Y": "#...#/#...#/.#.#./..#../..#../..#../..#..", "Z": "#####/....#/...#./..#../.#.../#..../#####",
    "a": "//.##./...#/.###/#..#/.###", "b": "#.../#.../###./#..#/#..#/#..#/###.", "c": "//.##/#../#../#../.##", "d": "...#/...#/.###/#..#/#..#/#..#/.###",
    "e": "//.##./#..#/####/#.../.##.", "f": ".##/.#./###/.#./.#./.#./.#.", "g": "//.###/#..#/#..#/#..#/.###/...#/.##.", "h": "#.../#.../###./#..#/#..#/#..#/#..#",
    "i": "#//#/#/#/#/#", "j": ".#//.#/.#/.#/.#/.#/.#/#.", "k": "#.../#.../#..#/#.#./##../#.#./#..#", "l": "#./#./#./#./#./#./.#", "m": "//####./#.#.#/#.#.#/#.#.#/#.#.#",
    "n": "//###./#..#/#..#/#..#/#..#", "o": "//.##./#..#/#..#/#..#/.##.", "p": "//###./#..#/#..#/#..#/###./#.../#...", "q": "//.###/#..#/#..#/#..#/.###/...#/...#",
    "r": "//#.#/##./#../#../#..", "s": "//.###/#.../.##./...#/###.", "t": ".#./.#./###/.#./.#./.#./..#", "u": "//#..#/#..#/#..#/#..#/.###", "v": "//#...#/#...#/#...#/.#.#./..#..",
    "w": "//#...#/#.#.#/#.#.#/#.#.#/.#.#.", "x": "//#..#/#..#/.##./#..#/#..#", "y": "//#..#/#..#/#..#/#..#/.###/...#/.##.", "z": "//####/...#/.##./#.../####", "ı": "//#/#/#/#/#", "ȷ": "//.#/.#/.#/.#/.#/.#/#.",
    "0": ".###./#...#/#...#/#.#.#/#...#/#...#/.###.", "1": ".#./##./.#./.#./.#./.#./###", "2": ".###./#...#/....#/..##./.#.../#..../#####", "3": ".###./#...#/....#/..##./....#/#...#/.###.",
    "4": "...#./..##./.#.#./#..#./#####/...#./...#.", "5": "#####/#..../####./....#/....#/#...#/.###.", "6": ".###./#..../#..../####./#...#/#...#/.###.", "7": "#####/....#/...#./..#../.#.../.#.../.#...",
    "8": ".###./#...#/#...#/.###./#...#/#...#/.###.", "9": ".###./#...#/#...#/.####/....#/....#/.###.",
    ".": "//////#", ",": "/////.#/.#/#.", ":": "///#///#", ";": "///.#///.#/#.", "!": "#/#/#/#/#//#", "?": ".##./#..#/...#/..#./.#..//.#..", "'": "#/#", '"': "#.#/#.#", "-": "////###", "–": "////####", "—": "////######",
    "+": "///.#./###/.#.", "=": "///###//###", "/": "...#/...#/..#./..#./.#../.#../#...", "\\": "#.../#.../.#../.#../..#./..#./...#", "|": "#/#/#/#/#/#/#/#",
    "(": ".#/#./#./#./#./#./.#", ")": "#./.#/.#/.#/.#/.#/#.", "[": "##/#./#./#./#./#./##", "]": "##/.#/.#/.#/.#/.#/##", "<": "//..#/.#./#../.#./..#", ">": "//#../.#./..#/.#./#..", "‹": "//..#/.#./#../.#./..#", "›": "//#../.#./..#/.#./#..",
    "&": ".##../#..#./#.#../.#.../#.#.#/#..#./.##.#", "%": "##..#/##..#/...#./..#../.#.../#..##/#..##", "#": ".#.#./.#.#./#####/.#.#./#####/.#.#./.#.#.", "*": "/#.#/.#./#.#", "@": ".###./#...#/#.###/#.#.#/#.###/#..../.####", "_": "///////####",
    "…": "//////#.#.#", "·": "////#", "•": "///##/##", "“": ".#.#/#.#.", "”": ".#.#/#.#.", "‘": ".#/#.", "’": ".#/#.", "×": "//#.#/#.#/.#./#.#/#.#", "$": "..#../.####/#.#../.###./..#.#/####./..#..", "~": "///.#.#/#.#.",
    "ß": ".##./#..#/#..#/#.#./#..#/#..#/#.#.", "æ": "//.##.#./...#.#/.#####/#..#../.##.##", "ø": "//.###/#.##/#.##/##.#/###.", "€": ".###/#.../###./#.../###./#.../.###", "°": ".#./#.#/.#.", "→": "///..#./#####/..#.", "←": "///.#../#####/.#..",
}
#: What can stand on or under a letter: its rows, the lowest (or under the line, the first) one nearest to the letter.
MARKS = {"\u0308": "#.#", "\u0301": ".#/#.", "\u0300": "#./.#", "\u0302": ".#./#.#", "\u0306": "#..#/.##.", "\u0307": "#", "\u030c": "#.#/.#.", "\u0303": ".#.#/#.#.", "\u030a": ".#./#.#/.#.", "\u0304": "###", "\u030b": ".#.#/#.#."}
UNDER = {"\u0327": ".#/#.", "\u0328": "#./.#"}


def pixels(rows):
    """The pixels of a picture as (column, row above the line)."""
    return {(x, 6 - y) for y, row in enumerate(rows.split("/")) for x, dot in enumerate(row) if dot == "#"}


def accented(letter):
    base, *marks = unicodedata.normalize("NFD", letter)
    above = any(mark in MARKS for mark in marks)
    body = pixels(LETTERS[{"i": "ı", "j": "ȷ"}.get(base, base) if above else base])
    wide, top = max(x for x, _ in body) + 1, max(y for _, y in body)
    for mark in marks:
        rows = (MARKS.get(mark) or UNDER[mark]).split("/")
        left = (wide - len(rows[0])) // 2
        start = top + 1 + len(rows) if mark in MARKS else -1
        body |= {(left + x, start - y) for y, row in enumerate(rows) for x, dot in enumerate(row) if dot == "#"}
    least = min(x for x, _ in body)
    return {(x - least, y) for x, y in body}


def outline(cells):
    """The edge of all pixels together, so that no hairlines show between them."""
    edges = {}
    for x, y in cells:
        for a, b, other in [((x, y), (x, y + 1), (x - 1, y)), ((x, y + 1), (x + 1, y + 1), (x, y + 1)), ((x + 1, y + 1), (x + 1, y), (x + 1, y)), ((x + 1, y), (x, y), (x, y - 1))]:
            if other not in cells:
                edges.setdefault(a, []).append(b)
    pen = TTGlyphPen(None)
    while edges:
        start = at = next(iter(edges))
        way, loop = None, []
        while True:
            out = edges[at]
            # Where two pixels only touch at a corner, the way goes back around the same pixel.
            to = out[0] if len(out) == 1 else next(end for end in out if (end[0] - at[0], end[1] - at[1]) == (way[1], -way[0])) if way else out[0]
            out.remove(to)
            if not out:
                del edges[at]
            turn = (to[0] - at[0], to[1] - at[1])
            if turn != way:
                loop.append(at)
            way, at = turn, to
            if at == start:
                break
        pen.moveTo((loop[0][0] * DOT, loop[0][1] * DOT))
        for x, y in loop[1:]:
            pen.lineTo((x * DOT, y * DOT))
        pen.closePath()
    return pen.glyph()


def build(to):
    shapes = {letter: pixels(rows) for letter, rows in LETTERS.items()}
    for code in [*range(0xC0, 0x180), 0x218, 0x219, 0x21A, 0x21B]:
        base, *marks = unicodedata.normalize("NFD", chr(code))
        if marks and base in LETTERS and all(mark in MARKS or mark in UNDER for mark in marks):
            shapes[chr(code)] = accented(chr(code))
    names = {letter: f"u{ord(letter):04X}" for letter in shapes}
    box = outline({(x, y) for x in range(4) for y in range(7) if x in (0, 3) or y in (0, 6)})
    glyphs = {".notdef": box, "space": TTGlyphPen(None).glyph(), **{names[letter]: outline(cells) for letter, cells in shapes.items()}}
    widths = {".notdef": (5 * DOT, 0), "space": (3 * DOT, 0), **{names[letter]: ((max(x for x, _ in cells) + 2) * DOT, min(x for x, _ in cells) * DOT) for letter, cells in shapes.items()}}
    font = FontBuilder(1000, isTTF=True)
    font.setupGlyphOrder(list(glyphs))
    font.setupCharacterMap({32: "space", 0xA0: "space", **{ord(letter): name for letter, name in names.items()}})
    font.setupGlyf(glyphs)
    font.setupHorizontalMetrics(widths)
    font.setupHorizontalHeader(ascent=900, descent=-200)
    font.setupNameTable({"familyName": "Coppicer Pixel", "styleName": "Regular", "copyright": "Part of Coppicer, under the same licence"})
    font.setupOS2(sTypoAscender=900, sTypoDescender=-200, usWinAscent=1000, usWinDescent=200, sxHeight=500, sCapHeight=700)
    font.setupPost()
    font.font.flavor = "woff"
    # The same letters always give the same file.
    font.font.recalcTimestamp = False
    font.font["head"].created = font.font["head"].modified = 3_800_000_000
    font.save(to)
    print(f"{len(glyphs)} glyphs, {to.stat().st_size} bytes")


build(Path(__file__).with_name("coppicer-pixel.woff"))
