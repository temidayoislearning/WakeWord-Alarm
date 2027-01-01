#!/bin/bash
# Signs a store bundle with WakeWord's private upload key, which must never be put in this repository.
#   UPLOAD_KEY_PASSWORD=... scripts/sign_bundle.sh <unsigned.aab> <upload-key.p12> <signed.aab>
set -euo pipefail
unsigned=$1 key=$2 signed=$3
jarsigner -keystore "$key" -storetype PKCS12 -storepass:env UPLOAD_KEY_PASSWORD \
  -sigalg SHA256withRSA -digestalg SHA-256 -signedjar "$signed" "$unsigned" wakeword-upload > /dev/null
jarsigner -verify "$signed" | grep -q "jar verified" && echo "Signed: $signed"
keytool -printcert -jarfile "$signed" | grep -m1 "SHA256:"
