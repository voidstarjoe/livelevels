package gen5

import (
	"slices"
	"testing"
	"time"

	"livelevels/retroarch/internal/contract"
)

// The end of a battle: its data is gone before the save's party has the results.
func TestSettle(t *testing.T) {
	mon := func(pid uint32, hp, exp int) contract.Mon {
		return contract.Mon{Slot: int(pid), PID: pid, OTID: 7, Exp: contract.Exp{Total: exp},
			PartyData: &contract.PartyData{HP: contract.HP{Current: hp, Max: 50}}}
	}
	before := []any{mon(1, 50, 100), mon(2, 40, 200)}
	after := []any{mon(1, 20, 180), mon(2, 30, 260)}
	t0 := time.Unix(1000, 0)
	var l *Live
	start := func() { l = &Live{save: &contract.Save{}, fought: &fought{saved: before, live: after}} }
	check := func(what string, saved []any, ms int, hp ...int) {
		t.Helper()
		party := slices.Clone(saved)
		l.settle(party, t0.Add(time.Duration(ms)*time.Millisecond))
		for i, want := range hp {
			if got := party[i].(contract.Mon).HP.Current; got != want {
				t.Errorf("%s: Pokemon %d has %d HP, not %d", what, i+1, got, want)
			}
		}
	}

	start()
	check("not written yet", before, 0, 20, 30)
	check("still not", before, 3000, 20, 30)
	check("half written", []any{after[0], before[1]}, 3100, 20, 30)
	check("written", after, 3200, 20, 30)
	check("healed later", before, 3900, 50, 40) // (as before the battle: not taken for an old reading)

	start()
	check("healed at once", []any{mon(1, 50, 180), mon(2, 40, 260)}, 0, 50, 40)

	start()
	check("never written", before, 0, 20, 30)
	check("no more waiting", before, 5100, 50, 40)
	if before[0].(contract.Mon).HP.Current != 50 {
		t.Error("the reading itself was changed")
	}
}
