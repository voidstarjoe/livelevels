// Package gen3 reads the Game Boy Advance Pokemon games: the same engine as the mGBA
// backend's Lua one (backends/mgba/livelevels/gen3, dto.lua), kept equal by parity_test.go.
package gen3

import (
	_ "embed"
	"encoding/binary"
	"encoding/json"

	"livelevels/retroarch/internal/contract"
	"livelevels/retroarch/internal/retroarch"
)

// The profiles are the mGBA backend's (backends/mgba/livelevels/profiles), written here by
// `mise run profiles`: never edit this copy. What each address is, is told there.
//
//go:embed profiles.json
var profilesJSON []byte

// Profile: one ROM's addresses and rules.
type Profile struct {
	ID          string
	Family      string
	Name        string
	GameCode    string // "AGB-" and the cartridge's code
	Generation  int
	Language    string
	Fingerprint []struct {
		Addr uint32
		Text string
	}
	RivalClasses    []int
	RivalNameOffset uint32
	NobodyFlags     uint32 // the kinds of battle with no Pokemon of the player's on the field
	SafariBytes     uint32 // in gBattleStruct
	Daycare         struct {
		MonSize, Steps uint32
		Places         []Place
	}
	MoveCount, MachineCount, LocationCount int
	TMHMFormat                             string
	TutorCount, TutorBytes                 int
	TutorExtra                             []struct{ Move, Species int } // in the game's code, not in its tables
	MapNameStride, MapNameOffset           uint32
	Rules                                  contract.Rules
	Addr                                   struct {
		// RAM
		PlayerPartyCount, PlayerParty, EnemyParty       uint32
		SaveBlock1Ptr, SaveBlock2Ptr, PokemonStoragePtr uint32
		GMainInBattle, BattleTypeFlags, BattlersCount   uint32
		BattlerPartyIdx, BattleMons, TrainerOpponentA   uint32
		QuestLogState                                   uint32 // 0: the game has none
		BattleStructPtr, SafariBalls                    uint32 // 0: not known
		// ROM
		BaseStats, AbilityNames, AbilityDescs, SpeciesNames uint32
		Evolutions, ExpTables, Trainers, TrainerClassNames  uint32
		NationalDex, MonIcons, MonIconPalIdx, MonIconPals   uint32
		Items, HeldItemIcon, HeldItemPal                    uint32
		BattleMoves, MoveNames, TypeEffectiveness, MapNames uint32
		LevelUpLearnsets, EggMoves                          uint32
		TMHMLearnsets, MachineMoves                         uint32
		TutorMoves, TutorLearnsets                          uint32
	}
}

// Place: a Day Care, in SaveBlock1.
type Place struct {
	ID       string
	Offset   uint32
	Count    int
	EggPID   uint32 // 0: it makes no eggs
	EggSteps uint32
}

var Profiles = func() (p []*Profile) {
	if err := json.Unmarshal(profilesJSON, &p); err != nil {
		panic(err)
	}
	for _, x := range p {
		if x.MapNameStride == 0 {
			x.MapNameStride = 4
		}
	}
	return p
}()

type Memory = retroarch.Memory

type rng = retroarch.Range

var le = binary.LittleEndian

// CodeAddr is the game code in the cartridge's header.
const CodeAddr = romBase + 0xAC

// Detect finds the running game's profile: its code, then the texts that tell apart ROMs with
// the same code. A nil profile: not a supported game.
func Detect(mem Memory) (p *Profile, code string, err error) {
	b, err := mem.Read(rng{Addr: CodeAddr, Len: 4})
	if err != nil {
		return nil, "", err
	}
	for _, c := range b[0] {
		if c < 0x20 || c > 0x7E {
			return nil, "", nil
		}
	}
	code = "AGB-" + string(b[0])
	for _, p := range Profiles {
		if p.GameCode != code {
			continue
		}
		var ranges []rng
		for _, f := range p.Fingerprint {
			ranges = append(ranges, rng{Addr: f.Addr, Len: len(f.Text) + 1})
		}
		b, err := mem.Read(ranges...)
		if err != nil {
			return nil, code, err
		}
		same := true
		for i, f := range p.Fingerprint {
			same = same && Text(b[i]) == f.Text
		}
		if same {
			return p, code, nil
		}
	}
	return nil, code, nil
}
