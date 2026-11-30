package core

import (
	"reflect"
	"testing"
)

func TestTailwindBackgroundGradientIsAnImage(t *testing.T) {
	cases := map[string]string{
		"#ffffff":   "bg-[color:#ffffff]",
		"var(--bg)": "bg-[color:var(--bg)]",
		"linear-gradient(135deg, #7c3aed 0%, #f59e0b 100%)": "bg-[image:linear-gradient(135deg,_#7c3aed_0%,_#f59e0b_100%)]",
	}
	for in, want := range cases {
		got, ok := tailwindClassesFor("background", in)
		if !ok || !reflect.DeepEqual(got, []string{want}) {
			t.Errorf("background %q = %v, want %s", in, got, want)
		}
	}
}
