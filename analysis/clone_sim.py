"""Monte Carlo simulation of the cloned-QR attack (seeded, reproducible).
A counterfeiter copies the QR code of ONE genuine item onto K fake boxes. The K fakes and
the genuine item are sold in random order to K+1 different buyers. Each buyer scans the
QR right after buying (free, no wallet) and, with probability p, also tries to claim it.

Systems
  verify     centralized DB, or blockchain verify-only (original proposal): no ownership state
  v1_open    v1: claim needs no secret, first claimer wins
  v2_nolog   v2 without failed-claim record (ablation): claim needs the inside code, wrong code just reverts
  v2         v2 (this work): wrong-code attempts are recorded; later scans show a warning
  v2_full    v2, worst case: attacker opened a genuine box and also copied the inside code
Metrics
  fake_warned    share of fake buyers who see a warning (at scan or when claiming)
  genuine_locked share of genuine buyers who find the record already owned by someone else
  genuine_caution share of genuine buyers who see a failed-claim caution (they can still claim)
"""
import json, random, sys
K = int(sys.argv[1]) if len(sys.argv) > 1 else 100
TRIALS = int(sys.argv[2]) if len(sys.argv) > 2 else 4000
SYSTEMS = ['verify', 'v1_open', 'v2_nolog', 'v2', 'v2_full']

def run(system, p, rng):
    fw = ft = locked = caution = 0
    for _ in range(TRIALS):
        g = rng.randrange(K + 1)
        claimed = False; failed = 0
        for i in range(K + 1):
            genuine = i == g
            warned = claimed or (system == 'v2' and failed > 0)
            if genuine:
                locked += claimed; caution += (not claimed and system == 'v2' and failed > 0)
            if system != 'verify' and not claimed and rng.random() < p:
                if system in ('v2_nolog', 'v2') and not genuine:
                    warned = True; failed += 1          # wrong code
                else:
                    claimed = True
            if not genuine: ft += 1; fw += warned
    return fw / ft, locked / TRIALS, caution / TRIALS

ps = [round(x * 0.05, 2) for x in range(21)]
out = {'K': K, 'trials': TRIALS, 'p': ps}
for s in SYSTEMS:
    rng = random.Random(42)
    r = [run(s, p, rng) for p in ps]
    out[s] = {'fake_warned': [a for a, _, _ in r], 'genuine_locked': [b for _, b, _ in r], 'genuine_caution': [c for _, _, c in r]}
# sensitivity to the number of clones at p = 0.1
out['K_sweep'] = {'p': 0.1, 'K': [1, 5, 10, 25, 50, 100, 250]}
for s in ['v1_open', 'v2_nolog', 'v2']:
    vals = []
    for k in out['K_sweep']['K']:
        K = k; rng = random.Random(7); vals.append(run(s, 0.1, rng)[0])
    out['K_sweep'][s] = vals
json.dump(out, open('analysis/clone_sim.json', 'w'), indent=1)
idx = {0.1: 2, 0.3: 6, 0.5: 10, 1.0: 20}
for s in SYSTEMS:
    print(f"{s:9s} fake warned " + ' '.join(f"p={k}:{out[s]['fake_warned'][i]:.3f}" for k, i in idx.items()) +
          " | genuine locked " + ' '.join(f"{out[s]['genuine_locked'][i]:.3f}" for i in idx.values()) +
          " | caution " + ' '.join(f"{out[s]['genuine_caution'][i]:.3f}" for i in idx.values()))
print('K sweep p=0.1', out['K_sweep'])
