#!/usr/bin/env bash
# Download the raw inputs for build_data.py into data-raw/ (not committed).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data-raw && cd data-raw
NFHS=https://raw.githubusercontent.com/pratapvardhan/NFHS-5/master
curl -fsSLO "$NFHS/NFHS-5-States.csv"
curl -fsSLO "$NFHS/NFHS-5-Districts.csv"
curl -fsSL -o india_district.geojson https://raw.githubusercontent.com/geohacker/india/master/district/india_district.geojson
AQI=https://raw.githubusercontent.com/urbanemissions-info/AQI_bulletins/main/data/Processed
curl -fsSL -o aqi_2015_2025.csv "$AQI/AllIndiaBulletinsMaster2025_openrefined.csv"
curl -fsSL -o aqi_2026.csv "$AQI/AllIndiaBulletins_2026.csv"
echo "done: $(ls)"
