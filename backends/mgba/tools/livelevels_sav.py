#!/usr/bin/env python3
"""Show IVs/EVs of Pokemon in a Gen 3 FireRed/LeafGreen save (works with FRLG+).

Read-only: never writes to the save file.
Usage: livelevels_sav.py <file.sav> [--box]
"""
import struct
import sys

SECTION = 0x1000
SIG = 0x08012025
ORDERS = ["GAEM", "GAME", "GEAM", "GEMA", "GMAE", "GMEA", "AGEM", "AGME",
          "AEGM", "AEMG", "AMGE", "AMEG", "EGAM", "EGMA", "EAGM", "EAMG",
          "EMGA", "EMAG", "MGAE", "MGEA", "MAGE", "MAEG", "MEGA", "MEAG"]
NATURES = ["Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile",
           "Relaxed", "Impish", "Lax", "Timid", "Hasty", "Serious", "Jolly",
           "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash", "Calm",
           "Gentle", "Sassy", "Careful", "Quirky"]
# stat order in IV/EV data: HP Atk Def Spe SpA SpD
STATS = ["HP", "Atk", "Def", "Spe", "SpA", "SpD"]
# nature boost/penalty uses order Atk Def Spe SpA SpD
NAT_STATS = ["Atk", "Def", "Spe", "SpA", "SpD"]
HP_TYPES = ["Fighting", "Flying", "Poison", "Ground", "Rock", "Bug",
            "Ghost", "Steel", "Fire", "Water", "Grass", "Electric",
            "Psychic", "Ice", "Dragon", "Dark"]


def decode_text(b):
    out = []
    for c in b:
        if c == 0xFF:
            break
        if 0xBB <= c <= 0xD4:
            out.append(chr(ord("A") + c - 0xBB))
        elif 0xD5 <= c <= 0xEE:
            out.append(chr(ord("a") + c - 0xD5))
        elif 0xA1 <= c <= 0xAA:
            out.append(chr(ord("0") + c - 0xA1))
        elif c == 0x00:
            out.append(" ")
        else:
            out.append({0xAD: ".", 0xAE: "-", 0xB5: "♂", 0xB6: "♀",
                        0xB4: "'", 0xB8: ","}.get(c, "?"))
    return "".join(out)


def load_sections(data):
    """Return {section_id: bytes} for the most recent valid save slot."""
    best = None
    for slot in (0, 1):
        secs, idx = {}, None
        for i in range(14):
            off = (slot * 14 + i) * SECTION
            sec = data[off:off + SECTION]
            sid, _chk, sig, sidx = struct.unpack_from("<HHII", sec, 0xFF4)
            if sig != SIG:
                break
            secs[sid] = sec
            idx = sidx
        if len(secs) == 14 and (best is None or idx > best[0]):
            best = (idx, secs)
    if best is None:
        sys.exit("No valid save slot found in the file.")
    return best[1]


def parse_mon(raw, party=False):
    pid, otid = struct.unpack_from("<II", raw, 0)
    if pid == 0 and otid == 0:
        return None
    key = pid ^ otid
    enc = raw[32:80]
    dec = b"".join(struct.pack("<I", struct.unpack_from("<I", enc, i)[0] ^ key)
                   for i in range(0, 48, 4))
    order = ORDERS[pid % 24]
    sub = {order[i]: dec[i * 12:(i + 1) * 12] for i in range(4)}
    species = struct.unpack_from("<H", sub["G"], 0)[0]
    if species == 0:
        return None
    evs = list(sub["E"][0:6])
    ivword = struct.unpack_from("<I", sub["M"], 4)[0]
    ivs = [(ivword >> (5 * i)) & 31 for i in range(6)]
    is_egg = bool((ivword >> 30) & 1)
    mon = {
        "species": species,
        "name": decode_text(raw[8:18]),
        "nature": pid % 25,
        "ivs": ivs,
        "evs": evs,
        "egg": is_egg,
        "pokerus": sub["M"][0],
        "moves": list(struct.unpack_from("<4H", sub["A"], 0)),
        "pp": list(sub["A"][8:12]),
        "ppUps": sub["G"][8],
        "friendship": sub["G"][9],
        "otName": decode_text(raw[20:27]),
        "metLocation": sub["M"][1],
        "origin": struct.unpack_from("<H", sub["M"], 2)[0],
        "level": raw[84] if party else None,
        "stats": None,
    }
    if party:
        mhp, atk, dfn, spe, spa, spd = struct.unpack_from("<6H", raw, 88)
        mon["stats"] = [mhp, atk, dfn, spe, spa, spd]
    return mon


def hidden_power(ivs):
    # Gen 3 formula; bit order: HP Atk Def Spe SpA SpD
    t = sum(((iv & 1) << i) for i, iv in enumerate(ivs))
    p = sum((((iv >> 1) & 1) << i) for i, iv in enumerate(ivs))
    return HP_TYPES[t * 15 // 63], p * 40 // 63 + 30


def show(mon, label):
    n = mon["nature"]
    up, down = n // 5, n % 5
    nat = NATURES[n]
    if up != down:
        nat += f" (+{NAT_STATS[up]} -{NAT_STATS[down]})"
    lvl = f" Lv.{mon['level']}" if mon["level"] else ""
    egg = " [EGG]" if mon["egg"] else ""
    pkrs = " [Pokérus]" if mon["pokerus"] else ""
    print(f"\n{label}: {mon['name']}{lvl}{egg}{pkrs} — Nature: {nat}")
    hdr = "        " + "".join(f"{s:>6}" for s in STATS)
    print(hdr + "   Total")
    print("  IV    " + "".join(f"{v:>6}" for v in mon["ivs"]) + f"{sum(mon['ivs']):>8}")
    print("  EV    " + "".join(f"{v:>6}" for v in mon["evs"]) + f"{sum(mon['evs']):>8}  /510")
    if mon["stats"]:
        print("  Stats " + "".join(f"{v:>6}" for v in mon["stats"]))
    t, p = hidden_power(mon["ivs"])
    print(f"  Hidden Power: {t} {p}")


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1:
        sys.exit(__doc__)
    with open(args[0], "rb") as f:
        data = f.read()
    secs = load_sections(data)

    team = secs[1]
    count = struct.unpack_from("<I", team, 0x34)[0]
    print("=== PARTY ===")
    for i in range(min(count, 6)):
        raw = team[0x38 + i * 100:0x38 + (i + 1) * 100]
        mon = parse_mon(raw, party=True)
        if mon:
            show(mon, f"#{i + 1}")

    if "--box" in sys.argv:
        pc = b"".join(secs[s][:0xF80] for s in range(5, 14))
        print("\n=== PC BOXES ===")
        for i in range(420):
            raw = pc[4 + i * 80:4 + (i + 1) * 80]
            mon = parse_mon(raw)
            if mon:
                show(mon, f"Box {i // 30 + 1} slot {i % 30 + 1}")


if __name__ == "__main__":
    main()
