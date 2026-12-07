#!/usr/bin/env bash
# replay failed build-and-test runs until TARGET runs have e2e blobs
cd "$(dirname "$0")/.."; TARGET=${1:-27}; ok=0
while read id _; do
  [ $ok -ge $TARGET ] && break
  case " 47811927082 47816251096 47838759391 " in *" $id "*) continue;; esac
  out=$(bin/replay.sh $id); echo "$out" | tee -a collect.log
  [ -f runs/$id/spectra-report/summary.md ] && ok=$((ok+1))
done < failed-build-and-test.yaml.txt
echo "DONE: $ok runs replayed" | tee -a collect.log
