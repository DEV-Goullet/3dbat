#!/bin/bash
# Contrôle des écrans sur simulateurs : bancs, tests, captures dans ios/QA/captures (et en base64 dans le journal).
cd "$(dirname "$0")" && xcodegen generate || exit 1
(xcodebuild build-for-testing -project QA.xcodeproj -scheme QA -destination 'generic/platform=iOS Simulator' -derivedDataPath build 2>&1 | grep -E "error: |BUILD")
[ -d build/Build/Products/Debug-iphonesimulator/QATests-Runner.app/PlugIns ] || exit 1
FAIL=0
for D in "tel:iPhone 16 Pro" "pad:iPad Pro 11-inch"; do
  N=${D%%:*}
  T=$(xcrun simctl list devicetypes | grep "^${D#*:}" | grep -v Max | tail -1 | sed -E 's/.*\((com[^)]*)\).*/\1/')
  U=$(xcrun simctl create $N "$T"); xcrun simctl bootstatus $U -b >/dev/null
  for a in build/Build/Products/Debug-iphonesimulator/{Plan,Niche,Cadre,Logement}.app; do xcrun simctl install $U $a; done
  xcodebuild test-without-building -project QA.xcodeproj -scheme QA -destination "id=$U" -derivedDataPath build -only-testing:QATests/Reprise -only-testing:QATests/Tests/testScan -resultBundlePath $N.xcresult 2>&1 | grep -E "error: |TEST|passed|failed|COTES|LOG "
  [ ${PIPESTATUS[0]} = 0 ] || FAIL=1
  xcrun simctl shutdown $U
  xcrun xcresulttool export attachments --path $N.xcresult --output-path $N
  N=$N python3 - <<'P'
import json,subprocess,base64,os
N=os.environ['N']
for t in json.load(open(N+'/manifest.json')):
    for a in t['attachments']:
        n=a['suggestedHumanReadableName']
        if not n.startswith('SHOT_'): continue
        os.makedirs('captures',exist_ok=True); o='captures/'+N+'-'+n[5:].split('_')[0]+'.jpg'; subprocess.run(['sips','-Z','1300','-s','format','jpeg','-s','formatOptions','65',N+'/'+a['exportedFileName'],'--out',o],stdout=subprocess.DEVNULL)
        print('SHOT '+N+'-'+n[5:].split('_')[0],base64.b64encode(open(o,'rb').read()).decode(),flush=True)
P
done
python3 - <<'P'
import glob,json,os
for f in sorted(glob.glob(os.path.expanduser('~/Library/Logs/DiagnosticReports/*.ips')))[:6]:
    if not os.path.basename(f).startswith(('Niche','Plan','Cadre','Logement')): continue
    t=open(f).read(); d=json.loads(t[t.index('\n'):])
    im=d['usedImages']
    print('CRASH',os.path.basename(f),d.get('exception'),d.get('termination'),d.get('asi'))
    for x in d['threads'][d['faultingThread']]['frames'][:22]:
        print('CRASH  ',im[x['imageIndex']].get('name'),x.get('symbol'),x.get('sourceFile'),x.get('sourceLine'))
P
exit $FAIL
