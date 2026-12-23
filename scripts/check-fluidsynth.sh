#!/bin/bash
# Plays a note on every SoundFont in dist/ with FluidSynth, an implementation
# that shares no code with the one that wrote the files.
cd "$(dirname "$0")/.." || exit 1
shopt -s nullglob

files=(dist/*/instruments/*.sf[23])
failed=0
for file in "${files[@]}"; do
  output=$(fluidsynth -ni -F /dev/null "$file" test/notes.mid 2>&1)
  if [ $? -ne 0 ] || grep -q "error:" <<<"$output"; then
    echo "$file"
    echo "$output"
    failed=1
  fi
done
echo "Checked ${#files[@]} SoundFonts"
exit $failed
