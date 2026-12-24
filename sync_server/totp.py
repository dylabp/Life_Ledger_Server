"""Pure-stdlib RFC 6238 TOTP, at-rest secret encryption, and QR SVG generator.

Zero external dependencies:
- Uses base64/hmac/hashlib/struct/secrets from the Python standard library.
- Protects TOTP secrets at rest with Encrypt-then-MAC (HMAC-SHA256 CTR + HMAC-SHA256 tag)
  keyed from DATA_DIR/.totp_key (chmod 0600 on POSIX) or SYNC_TOTP_KEY env var.
- Renders a standards-compliant QR Code (ISO/IEC 18004 Byte mode, ECC Level L,
  Versions 1-10) directly to an SVG data URI compatible with strict CSP
  (img-src 'self' data:; style-src 'self').
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
import stat
import struct
import time
from pathlib import Path
from urllib.parse import quote


# ---------------- At-rest TOTP secret protection ----------------

def load_or_create_totp_key(data_dir: Path) -> bytes:
    env_k = os.environ.get("SYNC_TOTP_KEY", "").strip()
    if env_k:
        return hashlib.sha256(env_k.encode("utf-8")).digest()
    kp = Path(data_dir) / ".totp_key"
    if kp.is_file():
        raw = kp.read_bytes().strip()
        if len(raw) >= 32:
            try:
                return base64.b64decode(raw)[:32]
            except Exception:
                return hashlib.sha256(raw).digest()
    kp.parent.mkdir(parents=True, exist_ok=True)
    key = secrets.token_bytes(32)
    tmp = kp.with_suffix(".tmp")
    tmp.write_bytes(base64.b64encode(key))
    try:
        os.chmod(tmp, stat.S_IRUSR | stat.S_IWUSR)
    except OSError:
        pass
    tmp.replace(kp)
    try:
        os.chmod(kp, stat.S_IRUSR | stat.S_IWUSR)
    except OSError:
        pass
    return key


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    ctr = 0
    while len(out) < length:
        block = hmac.new(enc_key, nonce + struct.pack(">I", ctr), hashlib.sha256).digest()
        out.extend(block)
        ctr += 1
    return bytes(out[:length])


def seal_secret(secret_b32: str, master_key: bytes) -> str:
    """Encrypt a TOTP secret at rest using Encrypt-then-MAC (HMAC-SHA256 CTR + tag)."""
    enc_key = hmac.new(master_key, b"ll-totp-enc-v1", hashlib.sha256).digest()
    mac_key = hmac.new(master_key, b"ll-totp-mac-v1", hashlib.sha256).digest()
    nonce = secrets.token_bytes(16)
    pt = secret_b32.encode("utf-8")
    ks = _keystream(enc_key, nonce, len(pt))
    ct = bytes(a ^ b for a, b in zip(pt, ks))
    tag = hmac.new(mac_key, b"v1" + nonce + ct, hashlib.sha256).digest()
    return "v1:{}:{}:{}".format(
        base64.b64encode(nonce).decode("ascii"),
        base64.b64encode(ct).decode("ascii"),
        base64.b64encode(tag).decode("ascii"),
    )


def unseal_secret(sealed: str, master_key: bytes) -> str:
    """Verify MAC and decrypt a sealed TOTP secret."""
    parts = str(sealed or "").split(":")
    if len(parts) != 4 or parts[0] != "v1":
        raise ValueError("Invalid sealed TOTP secret format.")
    nonce = base64.b64decode(parts[1])
    ct = base64.b64decode(parts[2])
    tag = base64.b64decode(parts[3])
    enc_key = hmac.new(master_key, b"ll-totp-enc-v1", hashlib.sha256).digest()
    mac_key = hmac.new(master_key, b"ll-totp-mac-v1", hashlib.sha256).digest()
    exp_tag = hmac.new(mac_key, b"v1" + nonce + ct, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, exp_tag):
        raise ValueError("TOTP secret integrity check failed.")
    ks = _keystream(enc_key, nonce, len(ct))
    return bytes(a ^ b for a, b in zip(ct, ks)).decode("utf-8")


# ---------------- RFC 6238 TOTP ----------------

def generate_totp_secret(num_bytes: int = 20) -> str:
    """Generate a 160-bit Base32 TOTP secret (unpadded)."""
    return base64.b32encode(secrets.token_bytes(num_bytes)).decode("ascii").rstrip("=")


def _b32_decode_secret(secret_b32: str) -> bytes:
    clean = str(secret_b32 or "").strip().upper().replace(" ", "").replace("-", "")
    pad = (-len(clean)) % 8
    return base64.b32decode(clean + ("=" * pad))


def totp_at(secret_b32: str, for_time: float | None = None, step: int = 30, digits: int = 6) -> str:
    key = _b32_decode_secret(secret_b32)
    t = int(time.time() if for_time is None else for_time)
    counter = t // step
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = ((struct.unpack(">I", digest[offset:offset + 4])[0]) & 0x7FFFFFFF) % (10 ** digits)
    return str(code_int).zfill(digits)


def verify_totp(secret_b32: str, code: str, window: int = 1, step: int = 30, digits: int = 6, for_time: float | None = None) -> bool:
    cand = "".join(ch for ch in str(code or "") if ch.isdigit())
    if len(cand) != digits:
        return False
    now_t = time.time() if for_time is None else float(for_time)
    matched = False
    for delta in range(-window, window + 1):
        expected = totp_at(secret_b32, for_time=now_t + delta * step, step=step, digits=digits)
        if hmac.compare_digest(cand, expected):
            matched = True
    return matched


def build_otpauth_uri(username: str, secret_b32: str, issuer: str = "LifeLedger") -> str:
    label = f"{quote(issuer)}:{quote(str(username))}"
    return f"otpauth://totp/{label}?secret={quote(secret_b32)}&issuer={quote(issuer)}&algorithm=SHA1&digits=6&period=30"


# ---------------- Compact Pure-Python QR Code Generator (ECC-L, v1..v10) ----------------

_GF_EXP = [0] * 512
_GF_LOG = [0] * 256
_x = 1
for _i in range(255):
    _GF_EXP[_i] = _x
    _GF_LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    _GF_EXP[_i] = _GF_EXP[_i - 255]


def _gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _GF_EXP[_GF_LOG[a] + _GF_LOG[b]]


def _rs_gen_poly(deg: int) -> list[int]:
    poly = [1]
    for i in range(deg):
        nxt = [0] * (len(poly) + 1)
        root = _GF_EXP[i]
        for j, c in enumerate(poly):
            nxt[j] ^= c
            nxt[j + 1] ^= _gf_mul(c, root)
        poly = nxt
    return poly


def _rs_remainder(data: list[int], ec_len: int) -> list[int]:
    gen = _rs_gen_poly(ec_len)
    buf = list(data) + [0] * ec_len
    for i in range(len(data)):
        coef = buf[i]
        if coef != 0:
            for j in range(1, len(gen)):
                buf[i + j] ^= _gf_mul(gen[j], coef)
    return buf[len(data):]


# (version, total_data_cw, ec_cw_per_block, g1_blocks, g1_data_cw, g2_blocks, g2_data_cw, align_centers)
_QR_SPEC_L = [
    None,
    (1, 19, 7, 1, 19, 0, 0, []),
    (2, 34, 10, 1, 34, 0, 0, [6, 18]),
    (3, 55, 15, 1, 55, 0, 0, [6, 22]),
    (4, 80, 20, 1, 80, 0, 0, [6, 26]),
    (5, 108, 26, 1, 108, 0, 0, [6, 30]),
    (6, 136, 18, 2, 68, 0, 0, [6, 34]),
    (7, 156, 20, 2, 78, 0, 0, [6, 22, 38]),
    (8, 194, 24, 2, 97, 0, 0, [6, 24, 42]),
    (9, 232, 30, 2, 116, 0, 0, [6, 26, 46]),
    (10, 274, 18, 2, 68, 2, 69, [6, 28, 50]),
]


def _pick_version(byte_len: int) -> tuple:
    for v in range(1, len(_QR_SPEC_L)):
        spec = _QR_SPEC_L[v]
        # Byte mode indicator (4 bits) + length (8 bits for v1..9, 16 bits for v10)
        len_bits = 8 if v <= 9 else 16
        cap_bytes = (spec[1] * 8 - 4 - len_bits) // 8
        if byte_len <= cap_bytes:
            return spec
    raise ValueError("Payload too long for QR Code generator.")


def _bch_format_bits(mask: int) -> int:
    # ECC Level L = 01
    data = (0b01 << 3) | (mask & 7)
    d = data << 10
    gen = 0x537
    for i in range(4, -1, -1):
        if d & (1 << (i + 10)):
            d ^= gen << i
    return ((data << 10) | d) ^ 0x5412


def _bch_version_bits(ver: int) -> int:
    d = ver << 12
    gen = 0x1F25
    for i in range(5, -1, -1):
        if d & (1 << (i + 12)):
            d ^= gen << i
    return (ver << 12) | d


def encode_qr_matrix(text: str) -> list[list[bool]]:
    payload = text.encode("utf-8")
    ver, total_data, ec_per_blk, g1_blk, g1_cw, g2_blk, g2_cw, aligns = _QR_SPEC_L[_pick_version(len(payload))[0]]
    size = 17 + 4 * ver

    # 1. Build bit stream
    bits: list[int] = []
    def push(val: int, n: int) -> None:
        for i in range(n - 1, -1, -1):
            bits.append((val >> i) & 1)

    push(0b0100, 4)  # Byte mode
    push(len(payload), 8 if ver <= 9 else 16)
    for b in payload:
        push(b, 8)
    max_bits = total_data * 8
    push(0, min(4, max_bits - len(bits)))
    while len(bits) % 8 != 0:
        bits.append(0)
    data_cw: list[int] = []
    for i in range(0, len(bits), 8):
        v = 0
        for b in bits[i:i + 8]:
            v = (v << 1) | b
        data_cw.append(v)
    pad_bytes = (0xEC, 0x11)
    pi = 0
    while len(data_cw) < total_data:
        data_cw.append(pad_bytes[pi & 1])
        pi += 1

    # 2. Split into blocks & compute RS ECC
    blocks: list[list[int]] = []
    ec_blocks: list[list[int]] = []
    pos = 0
    for _ in range(g1_blk):
        blk = data_cw[pos:pos + g1_cw]
        pos += g1_cw
        blocks.append(blk)
        ec_blocks.append(_rs_remainder(blk, ec_per_blk))
    for _ in range(g2_blk):
        blk = data_cw[pos:pos + g2_cw]
        pos += g2_cw
        blocks.append(blk)
        ec_blocks.append(_rs_remainder(blk, ec_per_blk))

    # 3. Interleave
    interleaved: list[int] = []
    max_blk_len = max(len(b) for b in blocks)
    for i in range(max_blk_len):
        for blk in blocks:
            if i < len(blk):
                interleaved.append(blk[i])
    for i in range(ec_per_blk):
        for ecb in ec_blocks:
            interleaved.append(ecb[i])

    stream: list[int] = []
    for cw in interleaved:
        for i in range(7, -1, -1):
            stream.append((cw >> i) & 1)

    # 4. Initialize matrix + function modules
    mat = [[False] * size for _ in range(size)]
    func = [[False] * size for _ in range(size)]

    def set_fn(r: int, c: int, val: bool) -> None:
        if 0 <= r < size and 0 <= c < size:
            mat[r][c] = val
            func[r][c] = True

    def place_finder(tr: int, tc: int) -> None:
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                r, c = tr + dr, tc + dc
                if 0 <= r < size and 0 <= c < size:
                    in_outer = 0 <= dr <= 6 and 0 <= dc <= 6
                    on_border = dr in (0, 6) or dc in (0, 6)
                    in_center = 2 <= dr <= 4 and 2 <= dc <= 4
                    set_fn(r, c, in_outer and (on_border or in_center))

    place_finder(0, 0)
    place_finder(0, size - 7)
    place_finder(size - 7, 0)

    # Timing patterns
    for i in range(8, size - 8):
        val = (i % 2 == 0)
        set_fn(6, i, val)
        set_fn(i, 6, val)

    # Alignment patterns
    for ar in aligns:
        for ac in aligns:
            if func[ar][ac]:
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    val = max(abs(dr), abs(dc)) in (0, 2)
                    set_fn(ar + dr, ac + dc, val)

    # Dark module
    set_fn(size - 8, 8, True)

    # Reserve format info cells
    for i in range(9):
        if not func[8][i]:
            set_fn(8, i, False)
        if not func[i][8]:
            set_fn(i, 8, False)
    for i in range(8):
        set_fn(8, size - 1 - i, False)
        set_fn(size - 1 - i, 8, False)

    # Version info for v >= 7
    if ver >= 7:
        vbits = _bch_version_bits(ver)
        for i in range(18):
            bit = bool((vbits >> i) & 1)
            a, b = i // 3, size - 11 + (i % 3)
            set_fn(a, b, bit)
            set_fn(b, a, bit)

    # 5. Place data bits in zigzag
    idx = 0
    up = True
    col = size - 1
    while col > 0:
        if col == 6:
            col -= 1
        rows = range(size - 1, -1, -1) if up else range(size)
        for r in rows:
            for dc in (0, -1):
                c = col + dc
                if not func[r][c]:
                    mat[r][c] = bool(stream[idx]) if idx < len(stream) else False
                    idx += 1
        up = not up
        col -= 2

    def mask_cond(m: int, r: int, c: int) -> bool:
        if m == 0:
            return (r + c) % 2 == 0
        if m == 1:
            return r % 2 == 0
        if m == 2:
            return c % 3 == 0
        if m == 3:
            return (r + c) % 3 == 0
        if m == 4:
            return ((r // 2) + (c // 3)) % 2 == 0
        if m == 5:
            return ((r * c) % 2) + ((r * c) % 3) == 0
        if m == 6:
            return (((r * c) % 2) + ((r * c) % 3)) % 2 == 0
        return (((r + c) % 2) + ((r * c) % 3)) % 2 == 0

    def apply_format(grid: list[list[bool]], m: int) -> None:
        fb = _bch_format_bits(m)
        for i in range(6):
            grid[i][8] = bool((fb >> i) & 1)
        grid[7][8] = bool((fb >> 6) & 1)
        grid[8][8] = bool((fb >> 7) & 1)
        grid[8][7] = bool((fb >> 8) & 1)
        for i in range(6):
            grid[8][5 - i] = bool((fb >> (9 + i)) & 1)
        for i in range(8):
            grid[8][size - 1 - i] = bool((fb >> i) & 1)
        for i in range(7):
            grid[size - 7 + i][8] = bool((fb >> (8 + i)) & 1)
        grid[size - 8][8] = True

    def penalty(grid: list[list[bool]]) -> int:
        score = 0
        for r in range(size):
            run = 1
            for c in range(1, size):
                if grid[r][c] == grid[r][c - 1]:
                    run += 1
                    if run == 5:
                        score += 3
                    elif run > 5:
                        score += 1
                else:
                    run = 1
        for c in range(size):
            run = 1
            for r in range(1, size):
                if grid[r][c] == grid[r - 1][c]:
                    run += 1
                    if run == 5:
                        score += 3
                    elif run > 5:
                        score += 1
                else:
                    run = 1
        for r in range(size - 1):
            for c in range(size - 1):
                v = grid[r][c]
                if grid[r][c + 1] == v and grid[r + 1][c] == v and grid[r + 1][c + 1] == v:
                    score += 3
        dark = sum(1 for r in range(size) for c in range(size) if grid[r][c])
        score += (abs(dark * 100 - (size * size) * 50) // (size * size * 5)) * 10
        return score

    best_grid = None
    best_score = 10 ** 9
    for m in range(8):
        cand = [row[:] for row in mat]
        for r in range(size):
            for c in range(size):
                if not func[r][c] and mask_cond(m, r, c):
                    cand[r][c] = not cand[r][c]
        apply_format(cand, m)
        sc = penalty(cand)
        if sc < best_score:
            best_score = sc
            best_grid = cand
    return best_grid  # type: ignore[return-value]


def qr_svg_data_uri(text: str, box_size: int = 5, border: int = 4) -> str:
    grid = encode_qr_matrix(text)
    n = len(grid)
    dim = (n + border * 2) * box_size
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {dim} {dim}" width="{dim}" height="{dim}" shape-rendering="crispEdges">',
        f'<rect width="{dim}" height="{dim}" fill="#ffffff"/>',
        '<path fill="#000000" d="',
    ]
    for r, row in enumerate(grid):
        y = (r + border) * box_size
        for c, cell in enumerate(row):
            if cell:
                x = (c + border) * box_size
                parts.append(f"M{x},{y}h{box_size}v{box_size}h-{box_size}z")
    parts.append('"/></svg>')
    svg_bytes = "".join(parts).encode("utf-8")
    return "data:image/svg+xml;base64," + base64.b64encode(svg_bytes).decode("ascii")
