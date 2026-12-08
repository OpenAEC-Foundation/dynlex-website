#!/usr/bin/env bash
# Runs on the web host after the exact staged site has passed the website tests.
set -euo pipefail

root=$1
stage=$2
release=$3
manual=$4
hostname=$(basename "$root")
[[ "$hostname" == dynlex.com && "$stage" == "$root"/.deploy/run.* && "$release" =~ ^[0-9a-f]{64}$ ]]
manifest=$stage/site/release.json
printf '%s  %s\n' "$release" "$manifest" | sha256sum --check
field() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$manifest" "$1"; }
master() { git ls-remote --exit-code "https://github.com/OpenAEC-Foundation/$1.git" refs/heads/master | cut -f1; }

# Actions concurrency groups belong to the caller repository. Both callers publish
# under this host lock and check freshness after acquiring it.
exec 9>"$root/.deploy/publish.lock"
flock -x 9
compiler=$(field compilerRevision)
compiler_head=$(master dynlex)
website=$(field websiteRevision)
website_head=$(master dynlex-website)
if [[ "$compiler" != "$compiler_head" || ( "$manual" != true && "$website" != "$website_head" ) ]]; then
    echo "A newer revision superseded this release; the live site is unchanged."
    exit 0
fi

release_path="$root/releases/$release"
mkdir -p "$root/releases"
if [[ -d "$release_path" ]]; then
    diff -qr "$stage/site" "$release_path"
else
    mv "$stage/site" "$release_path"
fi
[[ "$(stat -c %a "$release_path")" == 755 ]]
manifest=$release_path/release.json
python3 "$stage/publish_libraries.py" --root "$root"

config_path="/etc/nginx/sites-available/$hostname"
install -m 644 "$stage/nginx.conf" "$config_path"
ln -sfn "$config_path" "/etc/nginx/sites-enabled/$hostname"
nginx -t
systemctl reload nginx

touch "$release_path"
ln -sfn "releases/$release" "$root/current.next"
mv -Tf "$root/current.next" "$root/current"

public_site="https://$hostname"
release_url="$public_site/releases/$release"
curl_options=(--fail --silent --show-error --retry 3 --retry-all-errors --max-time 15)
for scheme in http https; do
    redirected=$(curl "${curl_options[@]}" --location --max-redirs 1 --head \
        --output /dev/null --write-out '%{url_effective}' "$scheme://www.$hostname/libraries/?download=1")
    [[ "$redirected" == "$public_site/libraries/?download=1" ]]
done
curl "${curl_options[@]}" --output "$stage/home.html" "$public_site/"
grep -Fq "src=\"/releases/$release/platform/start.js\"" "$stage/home.html"
for asset in platform/start.js application.wasm compiler/jemalloc-LICENSE.txt; do
    curl "${curl_options[@]}" --head --output /dev/null "$release_url/$asset"
done
curl "${curl_options[@]}" --max-time 120 --compressed -o "$stage/live.wasm" "$release_url/compiler/dynlex_web.wasm"
wasm_sha=$(field compilerWasmSha256)
printf '%s  %s\n' "$wasm_sha" "$stage/live.wasm" | sha256sum --check
curl "${curl_options[@]}" --output /dev/null "$public_site/libraries/"
curl "${curl_options[@]}" --output "$stage/catalog.json" "$public_site/libraries/index.json"
python3 -c 'import json,sys; print("\n".join(lib["source"]["url"] for lib in json.load(open(sys.argv[1]))["libraries"]))' \
    "$stage/catalog.json" > "$stage/archives"
while IFS= read -r archive; do
    curl "${curl_options[@]}" --head --output /dev/null "$public_site$archive"
done < "$stage/archives"

find "$root" -mindepth 1 -maxdepth 1 ! -name releases ! -name current ! -name libraries ! -name .deploy -exec rm -rf -- {} +
find "$root/releases" -mindepth 1 -maxdepth 1 -type d ! -name "$release" -mmin +1440 -exec rm -rf -- {} +
