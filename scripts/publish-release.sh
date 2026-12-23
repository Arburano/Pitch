#!/usr/bin/env bash
# CI: публікує реліз (джоб release у ci.yml). Потрібні gh, GH_TOKEN, APP_VERSION, GITHUB_SHA, RELEASE_NOTES.
# STUDY=true — новий реліз; інакше — нові APK Pitch і Sport замінюють старі в останньому релізі.
set -euo pipefail

# 404 (релізів ще немає) — не помилка.
last=$(gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .tag_name 2>/dev/null) || last=""
assets=""
[ -z "$last" ] || assets=$(gh release view "$last" --json assets --jq '.assets[].name')
others='_(pitch|sport)_android-arm64\.apk$'
mkdir -p previous release

if [ "$STUDY" = true ]; then
  if grep -qE "$others" <<<"$assets"; then
    gh release download "$last" --dir previous \
      --pattern "*_pitch_android-arm64.apk" --pattern "*_sport_android-arm64.apk"
  fi
  node scripts/release-assets.mjs artifacts release previous
  gh release create "v$APP_VERSION" release/* \
    --title "Study App $APP_VERSION" --notes "$RELEASE_NOTES" --target "$GITHUB_SHA" --latest
  exit
fi

[ -n "$last" ] || { echo "::notice::Ще немає релізу Study"; exit 0; }
node scripts/release-assets.mjs artifacts release
for file in release/*.apk; do
  [ -e "$file" ] || continue
  name=$(basename "$file")
  # Спершу новий файл, потім прибрати старий: реліз ні на мить не лишається без APK.
  gh release upload "$last" "$file" --clobber
  for old in $(grep -E "$others" <<<"$assets" || true); do
    if [ "${old#*_}" = "${name#*_}" ] && [ "$old" != "$name" ]; then
      gh release delete-asset "$last" "$old" --yes
    fi
  done
done
