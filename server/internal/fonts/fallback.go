package fonts

import (
	"strings"

	"github.com/go-text/typesetting/language"
)

const (
	EmojiFamily = "Noto Color Emoji"
	SansFamily  = "Noto Sans"
)

var scriptFamilies = map[language.Script]string{
	language.Arabic:     "Noto Sans Arabic",
	language.Armenian:   "Noto Sans Armenian",
	language.Bengali:    "Noto Sans Bengali",
	language.Devanagari: "Noto Sans Devanagari",
	language.Ethiopic:   "Noto Sans Ethiopic",
	language.Georgian:   "Noto Sans Georgian",
	language.Gujarati:   "Noto Sans Gujarati",
	language.Gurmukhi:   "Noto Sans Gurmukhi",
	language.Hangul:     "Noto Sans KR",
	language.Hebrew:     "Noto Sans Hebrew",
	language.Hiragana:   "Noto Sans JP",
	language.Katakana:   "Noto Sans JP",
	language.Kannada:    "Noto Sans Kannada",
	language.Khmer:      "Noto Sans Khmer",
	language.Lao:        "Noto Sans Lao",
	language.Malayalam:  "Noto Sans Malayalam",
	language.Mongolian:  "Noto Sans Mongolian",
	language.Myanmar:    "Noto Sans Myanmar",
	language.Oriya:      "Noto Sans Oriya",
	language.Sinhala:    "Noto Sans Sinhala",
	language.Syriac:     "Noto Sans Syriac",
	language.Tamil:      "Noto Sans Tamil",
	language.Telugu:     "Noto Sans Telugu",
	language.Thaana:     "Noto Sans Thaana",
	language.Thai:       "Noto Sans Thai",
	language.Tibetan:    "Noto Serif Tibetan",
	language.Bopomofo:   "Noto Sans TC",
}

func IsEmoji(r rune) bool {
	switch {
	case r >= 0x1F000 && r <= 0x1FAFF,
		r >= 0x2600 && r <= 0x27BF,
		r >= 0x2B00 && r <= 0x2BFF,
		r == 0x200D, r == 0xFE0F, r == 0x20E3,
		r >= 0xE0020 && r <= 0xE007F:
		return true
	}
	return false
}

func hanFamily(lang string) string {
	l := strings.ToLower(strings.ReplaceAll(lang, "_", "-"))
	switch {
	case strings.HasPrefix(l, "ko"):
		return "Noto Sans KR"
	case l == "zh-hant" || strings.HasPrefix(l, "zh-hant-") || l == "zh-tw" || l == "zh-hk" || l == "zh-mo":
		return "Noto Sans TC"
	case strings.HasPrefix(l, "zh"):
		return "Noto Sans SC"
	}
	return "Noto Sans JP"
}

func FallbackFamily(r rune, lang string) string {
	if IsEmoji(r) {
		return EmojiFamily
	}
	s := language.LookupScript(r)
	if s == language.Han {
		return hanFamily(lang)
	}
	if f, ok := scriptFamilies[s]; ok {
		return f
	}
	return SansFamily
}
