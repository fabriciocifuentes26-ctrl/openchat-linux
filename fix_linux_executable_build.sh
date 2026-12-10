#!/usr/bin/env bash
# fix_linux_executable_build.sh
#
# Fixes "Request failed (502)" when the OpenChat Linux client loads the
# general server (channels / messages / friends) through openchat.loca.lt.
#
# What it does
#   1. Checks the public tunnel and tells you what the 502 actually means.
#   2. Patches the Python client that is embedded in each OpenChat ELF build:
#        - the channel + friends list (the "general server") is retried in the
#          background until it loads. Before, ONE 502 at start-up left it empty
#          until you restarted the app
#        - every GET (channels, messages, friends, me) is retried up to 6 times
#          with back-off, so a tunnel that is reconnecting no longer shows an error
#        - older builds that print a bare "Request failed (502)" get a clear message
#        - OPENCHAT_URL=https://... overrides the server address at run time
#      The patch is byte-for-byte the same length as the original payload, so it
#      works on every architecture (x64, x86, arm64, powerpc, ...). The stub that
#      launches Python is not touched.
#   3. Writes fixed copies to ./fixed/ and never modifies your originals.
#
# Usage
#   ./fix_linux_executable_build.sh                  # fixes every *.tar.gz / *_tar.gz here
#   ./fix_linux_executable_build.sh a.tar.gz b.tar.gz OpenChat
#   ./fix_linux_executable_build.sh --check          # only test the tunnel
#   ./fix_linux_executable_build.sh -o outdir ...    # choose the output folder
#
# Needs: bash and python3 (3.8+). Nothing is installed or downloaded.

set -u

URL="${OPENCHAT_URL:-https://sample-belfast-beginners-interventions.trycloudflare.com}"
OUT="fixed"
CHECK_ONLY=0
FILES=()

while [ $# -gt 0 ]; do
  case "$1" in
    --check) CHECK_ONLY=1 ;;
    -o|--out) shift; OUT="${1:?missing folder after -o}" ;;
    -h|--help) sed -n '2,28p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) FILES+=("$1") ;;
  esac
  shift
done

command -v python3 >/dev/null 2>&1 || { echo "python3 is required (the OpenChat client needs it too)."; exit 1; }

# ---------------------------------------------------------------- 1. tunnel check
echo "== Checking $URL =="
python3 - "$URL" <<'PY'
import sys, time, urllib.request, urllib.error
base = sys.argv[1].rstrip('/')
def get(path):
    req = urllib.request.Request(base + path, headers={
        "Accept": "application/json", "User-Agent": "OpenChatDesktop/2.0 (fix-check)",
        "bypass-tunnel-reminder": "1"})
    t = time.time()
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, r.read(300).decode('utf8', 'replace'), time.time() - t
    except urllib.error.HTTPError as e:
        return e.code, e.read(300).decode('utf8', 'replace'), time.time() - t
    except Exception as e:
        return 0, str(e), time.time() - t
codes = []
for n in range(3):
    code, body, dt = get('/api/health')
    codes.append(code)
    print(f"  /api/health try {n+1}: HTTP {code or 'no response'} in {dt:.1f}s")
    time.sleep(1)
if all(c == 200 for c in codes):
    print("  OK: the tunnel and the server both answer. The client patch below will\n"
          "  still make it ride out short tunnel drops.")
elif any(c in (502, 503, 504) for c in codes):
    print("""
  The tunnel is reachable but it can't get through to the OpenChat server (HTTP 502).
  That is a HOST-side problem, not a bug in the Linux client. Check on the computer
  that runs server.js, in this order:
    1. Is server.js running?            ->  http://127.0.0.1:3000/api/health
    2. Is localtunnel running?          ->  look for the 'oc-tunnel' window
    3. Most common cause: localtunnel connects to "localhost", which newer Node
       versions resolve to IPv6 (::1), but server.js listens only on 127.0.0.1
       (IPv4). Start the tunnel with the local host pinned:
           npx localtunnel --port 3000 --local-host 127.0.0.1 --subdomain openchat
       or just use the included openchat-tunnel.mjs / restart_localtunnel.bat,
       which do that and restart the tunnel automatically if it drops.
""")
elif any(c == 0 for c in codes):
    print("  Could not reach loca.lt at all from this machine. Check your internet/DNS/firewall.")
else:
    print(f"  Unexpected status {codes}. Open {base}/api/health in a browser to see the page.")
PY

[ "$CHECK_ONLY" = 1 ] && exit 0

# ---------------------------------------------------------------- 2. find builds
if [ ${#FILES[@]} -eq 0 ]; then
  shopt -s nullglob
  FILES=( ./*.tar.gz ./*_tar.gz ./*.tgz )
  shopt -u nullglob
  # a loose ELF named OpenChat, only if there are no archives
  if [ ${#FILES[@]} -eq 0 ] && [ -f ./OpenChat ]; then FILES=( ./OpenChat ); fi
fi
if [ ${#FILES[@]} -eq 0 ]; then
  echo
  echo "No builds found. Put the OpenChat-linux-*.tar.gz files next to this script,"
  echo "or pass them as arguments."
  exit 1
fi

mkdir -p "$OUT"
echo
echo "== Patching ${#FILES[@]} build(s) -> $OUT/ =="

# ---------------------------------------------------------------- 3. patcher
python3 - "$OUT" "${FILES[@]}" <<'PY'
import io, os, struct, sys, tarfile, tokenize

MARK = b'# OpenChat native Linux desktop client (GTK3).'
END = b'if __name__ == "__main__":\n    main()\n'
MACHINES = {3: 'x86', 62: 'x86-64', 40: 'arm32', 183: 'arm64', 20: 'powerpc',
            21: 'powerpc64', 8: 'mips', 243: 'riscv', 22: 's390'}

def describe(d):
    endian = '<' if d[5] == 1 else '>'
    m = struct.unpack(endian + 'H', bytes(d[18:20]))[0]
    return f"{MACHINES.get(m, 'machine ' + str(m))}, {'64' if d[4] == 2 else '32'}-bit, {'little' if d[5] == 1 else 'big'}-endian"

def replace_once(text, old, new, what):
    if text.count(old) != 1:
        raise ValueError(f"unexpected client source (could not find: {what})")
    return text.replace(old, new, 1)

def strip_comment_lines(text):
    # Comment-only lines, found with the tokenizer so strings/CSS are never touched.
    lines = text.split('\n')
    drop = set()
    for tok in tokenize.generate_tokens(io.StringIO(text).readline):
        if tok.type == tokenize.COMMENT and tok.start[0] > 2 and not tok.line[:tok.start[1]].strip():
            drop.add(tok.start[0] - 1)
    return '\n'.join(l for i, l in enumerate(lines) if i not in drop)

def patch_text(text, budget):
    t = text
    t = replace_once(t, '        attempts = max(1, int(attempts))\n',
        '        attempts = max(1, int(attempts))\n'
        '        if method == "GET": attempts = max(attempts, 6)\n', 'retry loop')
    # The channel + friends list is loaded once at start-up. If that single call hits a 502
    # the list stays empty ("can't load the general server") until the app is restarted.
    # Keep retrying it in the background until it succeeds.
    t = replace_once(t, '                friends = self.api.friends()\n                ui(self.apply_lists, channels, friends)\n            except Exception as exc:\n',
        '                friends = self.api.friends()\n                ui(self.apply_lists, channels, friends)\n            except Exception as exc:\n'
        '                if not getattr(self, "_lr", 0):\n'
        '                    self._lr = 1\n'
        '                    ui(GLib.timeout_add_seconds, 5, lambda: setattr(self, "_lr", 0) or self.refresh_lists() or False)\n',
        'channel list loader')
    # Older builds show a bare "Request failed (502)"; newer ones already explain it.
    if 'tunnel is reconnecting' not in t:
        t = replace_once(t, '                raise RuntimeError(message)\n',
            '                if exc.code in (502, 503, 504):\n'
            '                    message = f"The OpenChat tunnel could not reach the server (HTTP {exc.code}); retrying."\n'
            '                raise RuntimeError(message)\n', 'HTTP error branch')
    t = replace_once(t, 'API_BASE = "https://sample-belfast-beginners-interventions.trycloudflare.com"\nCONFIG_DIR',
        'API_BASE = os.environ.get("OPENCHAT_URL") or "https://sample-belfast-beginners-interventions.trycloudflare.com"\nCONFIG_DIR', 'API_BASE')
    t = replace_once(t, '    global API_BASE\n    API_BASE = "https://sample-belfast-beginners-interventions.trycloudflare.com"\n', '    global API_BASE\n', 'main()')
    # Make room if needed: docstring first, then comment-only lines.
    if len(t.encode()) > budget:
        a = t.find('    """Small JSON client')
        b = t.find('"""', a + 10) + 4 if a >= 0 else -1
        if a >= 0 and b > a:
            t = t[:a] + t[b:].lstrip('\n')
    if len(t.encode()) > budget:
        t = strip_comment_lines(t)
    n = len(t.encode())
    if n > budget:
        raise ValueError(f"patch is {n - budget} bytes too large for this build")
    t += '\n' * (budget - n)          # pad: payload length must not change
    compile(t, 'OpenChat', 'exec')   # syntax check
    return t

def patch_elf(data):
    d = bytearray(data)
    if d[:4] != b'\x7fELF':
        return None, 'not an ELF file'
    i = d.find(MARK)
    if i < 0:
        return None, 'client payload not found (a different kind of build?)'
    e = d.find(END, i)
    if e < 0:
        return None, 'client payload end not found'
    e += len(END)
    orig = d[i:e].decode('utf8')
    if 'attempts = max(attempts, 6)' in orig:
        return None, 'already patched'
    new = patch_text(orig.rstrip('\n') + '\n', len(orig.encode())).encode()
    assert len(new) == e - i
    d[i:e] = new
    return bytes(d), describe(d)

def is_elf_member(m, data_head):
    return m.isfile() and os.path.basename(m.name) == 'OpenChat' and data_head[:4] == b'\x7fELF'

def main():
    out = sys.argv[1]
    bad = 0
    for path in sys.argv[2:]:
        name = os.path.basename(path)
        dest = os.path.join(out, name)
        try:
            if tarfile.is_tarfile(path):
                done = None
                with tarfile.open(path, 'r:*') as src, tarfile.open(dest, 'w:gz', compresslevel=9, format=tarfile.GNU_FORMAT) as dst:
                    for m in src.getmembers():
                        f = src.extractfile(m) if m.isfile() else None
                        blob = f.read() if f else None
                        if blob is not None and is_elf_member(m, blob):
                            new, info = patch_elf(blob)
                            if new is None:
                                raise ValueError(info)
                            blob, done = new, info
                            m.size = len(blob)
                        m.uid = m.gid = 0; m.uname = m.gname = 'root'
                        dst.addfile(m, io.BytesIO(blob) if blob is not None else None)
                if done is None:
                    os.remove(dest); raise ValueError('no OpenChat executable inside the archive')
                print(f"  fixed   {name}  [{done}]")
            else:
                blob = open(path, 'rb').read()
                new, info = patch_elf(blob)
                if new is None:
                    raise ValueError(info)
                open(dest, 'wb').write(new); os.chmod(dest, 0o755)
                print(f"  fixed   {name}  [{info}]")
        except Exception as ex:
            bad += 1
            if os.path.exists(dest) and not os.path.getsize(dest):
                os.remove(dest)
            print(f"  SKIPPED {name}: {ex}")
    sys.exit(1 if bad else 0)

main()
PY
STATUS=$?

echo
if [ $STATUS -eq 0 ]; then
  echo "Done. Fixed builds are in ./$OUT/ (originals untouched)."
  echo "Test:  tar -xzf $OUT/<build>.tar.gz && ./OpenChat/OpenChat"
else
  echo "Finished with some skipped builds (see above). The rest are in ./$OUT/."
fi
echo
echo "Reminder: the client patch makes the app tolerate short tunnel drops. A tunnel"
echo "that stays down needs fixing on the server PC (see the check at the top)."
exit $STATUS
