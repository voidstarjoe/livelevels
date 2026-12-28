package gen5

import "livelevels/retroarch/internal/contract"

// boxesAtOnce: they take turns, a few at each reading
const boxesAtOnce = 2

func (l *Live) Info() contract.Game {
	clock := "clock"
	return contract.Game{Code: l.P.Code, RomID: l.D.RomID, Profile: l.P.ID, Family: l.P.Family, Name: l.P.Name,
		Generation: 5, Language: "en", Settings: &contract.Settings{},
		Rules: &contract.Rules{IVMax: 31, EVCapStat: 255, EVCapTotal: 510, MaxLevel: 100, PhysicalSpecial: "by-move",
			NatureBoost: [2]int{110, 90}, HatchAbilities: true, HatchLevel: 1, TimeEvolutions: &clock}}
}

func (l *Live) Catalog() []byte { return l.D.Catalog }

func (l *Live) Icon(name string) *contract.Icon { return l.D.Icon(name) }

// Refresh reads the game (some of the PC's boxes too, when asked): the state to publish and,
// when it is "ok", the live data.
func (l *Live) Refresh(mem Memory, boxes bool) (state, message string, live *contract.Live, err error) {
	if boxes {
		if _, err = l.UpdateBoxes(mem, boxesAtOnce); err != nil {
			return "", "", nil, err
		}
	}
	live, err = l.Update(mem)
	return "ok", "", live, err
}
