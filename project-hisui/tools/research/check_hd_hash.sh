#!/usr/bin/env bash
# Reproduces research-report finding F1: upstream tools/ceus/hd_pack.py names textures with a different
# hash than the runtime uses by default. Compiles both functions from your own Ceus checkout.
# usage: check_hd_hash.sh <path to Ceus checkout>     (needs gcc)
# exit status: 0 = the hashes differ (finding holds), 1 = they match (upstream fixed it), 2 = bad usage
set -euo pipefail
ceus=${1:-}
[[ -f "$ceus/runtime/nvn/tex_hash.h" && -f "$ceus/tools/ceus/hd_native.c" ]] || { echo "usage: $0 <Ceus checkout>" >&2; exit 2; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
cp "$ceus/runtime/nvn/tex_hash.h" "$ceus/tools/ceus/hd_native.c" "$work/"
cat > "$work/t.c" <<'C'
#include <stdio.h>
#include "tex_hash.h"
uint64_t hash_full(const uint8_t *p, uint64_t n);
int main(void) {
    static uint8_t b[1 << 20];
    size_t sizes[] = {64, 4096, 65536, 1 << 20};
    int same = 0;
    for (size_t i = 0; i < sizeof b; i++) b[i] = (uint8_t)(i * 31 + 7);
    for (int k = 0; k < 4; k++) {
        uint64_t a = tex_hash_full(b, sizes[k]), c = hash_full(b, sizes[k]);
        same += a == c;
        printf("n=%7zu runtime=%016llx hd_pack=%016llx %s\n", sizes[k], (unsigned long long)a,
               (unsigned long long)c, a == c ? "MATCH" : "DIFFER");
    }
    printf("matches: %d/4\n", same);
    return same ? 1 : 0;
}
C
gcc -O2 -o "$work/t" "$work/t.c" "$work/hd_native.c"
"$work/t"
