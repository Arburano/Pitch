#!/usr/bin/env bash
# CI: публікує реліз (джоб release у ci.yml). Потрібні gh, GH_TOKEN, APP_VERSION, GITHUB_SHA, RELEASE_NOTES.
# STUDY=true — новий реліз; інакше — нові файли Pitch, Sport, Archive і AI Dock замінюють старі в останньому релізі.
set -euo pipefail

# 404 (релізів ще немає) — не помилка.
last=$(gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .tag_name 2>/dev/null) || last=""
assets=""
[ -z "$last" ] || assets=$(gh release view "$last" --json assets --jq '.assets[].name')
others='_(pitch_android-arm64\.apk|sport_android-arm64\.apk|archive_android-arm64\.apk|pitch_x64-setup\.exe|pitch_amd64\.AppImage|pitch_amd64\.deb|dock_android-arm64\.apk|dock_x64-setup\.exe|dock_amd64\.AppImage|dock_amd64\.deb)$'
mkdir -p previous release

if [ "$STUDY" = true ]; then
  if grep -qE "$others" <<<"$assets"; then
    gh release download "$last" --dir previous \
      --pattern "*_pitch_*" --pattern "*_sport_android-arm64.apk" --pattern "*_archive_android-arm64.apk" --pattern "*_dock_*" --pattern "latest-pitch.json"
  fi
  node scripts/release-assets.mjs artifacts release previous
  gh release create "v$APP_VERSION" release/* \
    --title "LifeOS $APP_VERSION" --notes "$RELEASE_NOTES" --target "$GITHUB_SHA" --latest
  exit
fi

[ -n "$last" ] || { echo "::notice::Ще немає релізу Study"; exit 0; }
RELEASE_TAG="$last" node scripts/release-assets.mjs artifacts release
# Маніфест оновлень — останнім (за абеткою він був би першим і вказував би на ще не завантажене).
for file in release/v* release/latest-pitch.json; do
  [ -e "$file" ] || continue
  name=$(basename "$file")
  # Спершу новий файл, потім прибрати старий: реліз ні на мить не лишається без файлу.
  gh release upload "$last" "$file" --clobber
  for old in $(grep -E "$others" <<<"$assets" || true); do
    if [ "${old#*_}" = "${name#*_}" ] && [ "$old" != "$name" ]; then
      gh release delete-asset "$last" "$old" --yes
    fi
  done
done
