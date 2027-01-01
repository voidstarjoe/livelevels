// Package contract holds the messages sent to the app (docs/dev/README.md, contract v2).
// A field left out (omitempty) means "this game doesn't have it", null "unknown".
package contract

const Version = 2

type Stats struct {
	HP  int `json:"hp"`
	Atk int `json:"atk"`
	Def int `json:"def"`
	Spe int `json:"spe"`
	SpA int `json:"spa"`
	SpD int `json:"spd"`
}

// BattleStats: Atk..SpD of a Pokemon on the field, before the stages.
type BattleStats struct {
	Atk int `json:"atk"`
	Def int `json:"def"`
	Spe int `json:"spe"`
	SpA int `json:"spa"`
	SpD int `json:"spd"`
}

type Stages struct {
	BattleStats
	Acc int `json:"acc"`
	Eva int `json:"eva"`
}

type HP struct {
	Current int `json:"current"`
	Max     int `json:"max"`
}

type Exp struct {
	Total      int  `json:"total"`
	LevelStart *int `json:"levelStart"`
	NextLevel  *int `json:"nextLevel"`
}

type Move struct {
	ID    int `json:"id"`
	PP    int `json:"pp"`
	PPMax int `json:"ppMax"`
}

type Pokerus struct {
	Strain   int `json:"strain"`
	DaysLeft int `json:"daysLeft"`
}

type Origin struct {
	OTName      string  `json:"otName"`
	OTFemale    bool    `json:"otFemale"`
	MetLocation int     `json:"metLocation"`
	MetLevel    int     `json:"metLevel"`
	MetDate     *string `json:"metDate,omitempty"`
	Game        int     `json:"game"`
	Ball        int     `json:"ball"`
}

// Invalid is sent for a slot that fails the game's checksum.
type Invalid struct {
	Slot    int  `json:"slot"`
	Invalid bool `json:"invalid"`
}

type Mon struct {
	Slot        int     `json:"slot"`
	PID         uint32  `json:"pid"`
	OTID        uint32  `json:"otId"`
	Nickname    string  `json:"nickname"`
	SpeciesID   int     `json:"speciesId"`
	Form        *int    `json:"form,omitempty"`
	Icon        string  `json:"icon,omitempty"`
	Level       int     `json:"level"`
	Exp         Exp     `json:"exp"`
	NatureID    int     `json:"natureId"`
	AbilitySlot int     `json:"abilitySlot"`
	AbilityID   int     `json:"abilityId,omitempty"`
	IVs         Stats   `json:"ivs"`
	EVs         Stats   `json:"evs"`
	Pokerus     Pokerus `json:"pokerus"`
	IsEgg       bool    `json:"isEgg"`
	Friendship  int     `json:"friendship"`
	HeldItemID  int     `json:"heldItemId"`
	Moves       []Move  `json:"moves"`
	Origin      Origin  `json:"origin"`
	*PartyData
}

// PartyData: what the game stores only for the party's Pokemon.
type PartyData struct {
	Stats      Stats   `json:"stats"`
	HP         HP      `json:"hp"`
	Status     *string `json:"status"`
	SleepTurns int     `json:"sleepTurns"`
}

type Active struct {
	Side     string      `json:"side"`
	Position int         `json:"position"`
	Slot     int         `json:"slot"`
	HP       HP          `json:"hp"`
	Stats    BattleStats `json:"stats"`
	Stages   Stages      `json:"stages"`
	Moves    []Move      `json:"moves"`
	Status   *string     `json:"status"`
	// SleepTurns left, where the battle tells them
	SleepTurns *int `json:"sleepTurns,omitempty"`
}

type Battle struct {
	Kind    string   `json:"kind"`
	Double  bool     `json:"double"`
	Pending bool     `json:"pending"`
	Active  []Active `json:"active"`
	Trainer *Trainer `json:"trainer"`
	Second  *Second  `json:"second,omitempty"`
	Ally    *Ally    `json:"ally,omitempty"`
	Safari  *Safari  `json:"safari,omitempty"`
}

// Safari: a battle of the Safari Zone; null what the backend doesn't read in this game.
type Safari struct {
	Balls     *int `json:"balls"`
	Catch     *int `json:"catch"`
	CatchBase *int `json:"catchBase"`
	Flee      *int `json:"flee"`
	Angry     *int `json:"angry"`
	Eating    *int `json:"eating"`
}

// Second: another opponent beside the first; their Pokemon follow the first one's in the list.
type Second struct {
	Trainer   *Trainer `json:"trainer"`
	FirstSlot int      `json:"firstSlot"`
}

// Ally: who fights beside the player, with Pokemon of their own.
type Ally struct {
	Trainer *Trainer `json:"trainer"`
	Party   []any    `json:"party"`
	Active  []Active `json:"active"`
}

type Trainer struct {
	ID        int    `json:"id"`
	ClassID   int    `json:"classId"`
	ClassName string `json:"className"`
	Name      string `json:"name"`
}

type Backend struct {
	Name     string `json:"name"`
	Version  string `json:"version"`
	Emulator string `json:"emulator"`
}

type Rules struct {
	IVMax           int     `json:"ivMax"`
	EVCapStat       int     `json:"evCapStat"`
	EVCapTotal      int     `json:"evCapTotal"`
	MaxLevel        int     `json:"maxLevel"`
	PhysicalSpecial string  `json:"physicalSpecial"`
	NatureBoost     [2]int  `json:"natureBoost"`
	HatchAbilities  bool    `json:"hatchAbilities"`
	HatchLevel      int     `json:"hatchLevel,omitempty"`
	TimeEvolutions  *string `json:"timeEvolutions"`
}

type Settings struct {
	IVCalc *string `json:"ivCalc"`
	EVCalc *string `json:"evCalc"`
}

type Game struct {
	Code       string    `json:"code"`
	RomID      string    `json:"romId,omitempty"`
	Profile    string    `json:"profile,omitempty"`
	Family     string    `json:"family,omitempty"`
	Name       string    `json:"name,omitempty"`
	Generation int       `json:"generation,omitempty"`
	Language   string    `json:"language,omitempty"`
	Rules      *Rules    `json:"rules,omitempty"`
	Settings   *Settings `json:"settings,omitempty"`
}

type Status struct {
	State   string  `json:"state"`
	Message *string `json:"message"`
	Reason  string  `json:"reason,omitempty"` // NoEmulator, or nothing
}

// NoEmulator: a "no-game" because the emulator doesn't answer (closed, or not set up).
const NoEmulator = "no-emulator"

type Save struct {
	ID           string `json:"id"`
	PlayerName   string `json:"playerName"`
	PlayerFemale bool   `json:"playerFemale"`
	TrainerID    int    `json:"trainerId"`
}

type Boxes struct {
	Current int      `json:"current"`
	Hashes  []string `json:"hashes"`
}

type Opponent struct {
	LastBattle bool  `json:"lastBattle"`
	Party      []any `json:"party"`
}

// Daycare: a Day Care holding Pokemon (DaycareMon or Invalid).
type Daycare struct {
	Place string `json:"place"`
	Mons  []any  `json:"mons"`
	*WaitingEgg
}

// WaitingEgg: only for a Day Care that makes eggs, where the backend can read them.
type WaitingEgg struct {
	Ready bool    `json:"eggReady"`
	PID   *uint32 `json:"eggPid"`
}

// DaycareMon is a Pokemon as it will be when taken back.
type DaycareMon struct {
	Mon
	Steps     int `json:"steps"`
	LevelLeft int `json:"levelLeft"`
}

// Live is the part of a snapshot that exists only while a supported game runs.
// A party or box entry is a Mon or an Invalid.
type Live struct {
	Party    []any    `json:"party"`
	Opponent Opponent `json:"opponent"`
	Battle   *Battle  `json:"battle"`
	Save     *Save    `json:"save"`
	Boxes    *Boxes   `json:"boxes"`
	Daycare  []any    `json:"daycare"`  // Daycare, only those holding Pokemon (nil: not read yet)
	EggSteps *int     `json:"eggSteps"` // (nil: not read yet)
}

type Snapshot struct {
	Type    string  `json:"type"`
	V       int     `json:"v"`
	Seq     int     `json:"seq"`
	Time    string  `json:"time"`
	Backend Backend `json:"backend"`
	Game    Game    `json:"game"`
	Status  Status  `json:"status"`
	*Live
}

type Box struct {
	V     int    `json:"v"`
	RomID string `json:"romId"`
	Save  string `json:"save"`
	Index int    `json:"index"`
	Name  string `json:"name"`
	Hash  string `json:"hash"`
	Mons  []any  `json:"mons"`
}

type Icon struct {
	Width   int      `json:"width"`
	Height  int      `json:"height"`
	Palette []string `json:"palette"`
	Pixels  string   `json:"pixels"`
}

type Evolution struct {
	Method int `json:"method"`
	Param  int `json:"param"`
	Target int `json:"target"`
}

type Species struct {
	Name        string      `json:"name"`
	Form        string      `json:"form,omitempty"`        // the form's name ("Heat Rotom")
	BaseSpecies int         `json:"baseSpecies,omitempty"` // an entry of a form: its species
	Forms       []string    `json:"forms,omitempty"`       // the names of the species' forms, by form number
	BaseStats   Stats       `json:"baseStats"`
	Types       []int       `json:"types"`
	GrowthRate  int         `json:"growthRate"`
	GenderRatio int         `json:"genderRatio"`
	NationalDex *int        `json:"nationalDex"`
	EVYield     Stats       `json:"evYield"`
	Abilities   []int       `json:"abilities"`
	Evolutions  []Evolution `json:"evolutions"`
	EggCycles   int         `json:"eggCycles"`
	EggGroups   []int       `json:"eggGroups"`
	Learnset    [][2]int    `json:"learnset"`
	EggMoves    []int       `json:"eggMoves"`
	Machines    []int       `json:"machines"`
	Tutors      []int       `json:"tutors"`
}

type Ability struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

type MoveInfo struct {
	Name     string `json:"name"`
	Type     int    `json:"type"`
	Category string `json:"category,omitempty"` // "physical", "special", "status"
	Power    int    `json:"power"`
	Accuracy int    `json:"accuracy"`
	PP       int    `json:"pp"`
}

type Catalog struct {
	V           int              `json:"v"`
	DataVersion int              `json:"dataVersion"`
	RomID       string           `json:"romId"`
	Species     map[int]Species  `json:"species"`
	Abilities   map[int]Ability  `json:"abilities"`
	Types       []string         `json:"types"`
	Machines    []int            `json:"machines"`
	Tutors      []int            `json:"tutors"`
	Items       map[int]string   `json:"items"`
	Moves       map[int]MoveInfo `json:"moves"`
	TypeChart   [][3]float64     `json:"typeChart"`
	Locations   map[int]string   `json:"locations"`
	ExpMax      []int            `json:"expMax"`
}
