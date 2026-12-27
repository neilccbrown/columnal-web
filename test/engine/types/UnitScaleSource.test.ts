// A user unit's scale is kept as it was written (not in Java, which kept the canonical rational, so saved 2.54
// as 127/50)
import { describe, expect, test } from "vitest";
import type { UnitIdentifier } from "../../../src/engine/anns/Annotations.js";
import { Rational } from "../../../src/engine/java/Rational.js";
import { SingleUnit } from "../../../src/engine/types/data/unit/SingleUnit.js";
import { UnitDeclaration } from "../../../src/engine/types/data/unit/UnitDeclaration.js";
import { UnitManager } from "../../../src/engine/types/data/unit/UnitManager.js";
import { Either } from "../../../src/engine/utility-adt/utility/adt/Either.js";
import { Pair } from "../../../src/engine/utility-adt/utility/adt/Pair.js";

const scaleOf = (m: UnitManager, name: string): string | null => m.getAllUserDeclared().get(name as UnitIdentifier)!.getRight("").getScaleText();

describe("Unit scales as written", () =>
{
    test("kept through loading and saving", () =>
    {
        const m = new UnitManager();
        m.loadUserUnits("@UNIT inchy \"I\" = 2.54 * cm\n@UNIT third \"T\" = 1/3 * m\n@UNIT kilox \"K\" = 10^3 * g\n@UNIT plain \"P\" = m\n@UNIT one \"O\" = 1 * m\n@UNIT zero \"Z\"\n");
        expect(scaleOf(m, "inchy")).toBe("2.54");
        expect(scaleOf(m, "third")).toBe("1/3");
        expect(scaleOf(m, "kilox")).toBe("10^3");
        expect(m.getAllUserDeclared().get("plain" as UnitIdentifier)!.getRight("").getScaleSource()).toBeNull();
        expect(scaleOf(m, "one")).toBe("1");
        expect(m.getAllUserDeclared().get("zero" as UnitIdentifier)!.getRight("").getScaleText()).toBeNull();
        const saved = m.save().join("\n");
        expect(saved).toContain("\"I\" = 2.54 * cm");
        expect(saved).toContain("\"T\" = 1/3 * m");
        expect(saved).toContain("\"K\" = 10^3 * g");
        expect(saved).toContain("\"P\" = m");
        expect(saved).toContain("\"O\" = 1 * m");
        // The same again when loaded again, and the scale means the same:
        const again = new UnitManager();
        again.loadUserUnits(saved + "\n");
        expect(again.save().join("\n")).toBe(saved);
        expect(again.canonicalise(again.loadUse("inchy")).getFirst()).toEqual(Rational.of(127n, 5000n));
        expect(again.canonicalise(again.loadUse("kilox")).getFirst()).toEqual(Rational.of(1000));
    });

    test("a declaration made without the text saves its rational, which loads back the same", () =>
    {
        const m = new UnitManager();
        m.addUserUnit(new Pair("inchy" as UnitIdentifier, Either.right<UnitIdentifier, UnitDeclaration>(new UnitDeclaration(new SingleUnit("inchy" as UnitIdentifier, "I", "", ""), new Pair(Rational.of(127n, 50n), m.loadUse("cm")), ""))));
        const saved = m.save().join("\n");
        expect(saved, saved).toContain("= 127/50 * cm");
        const again = new UnitManager();
        again.loadUserUnits(saved + "\n");
        expect(scaleOf(again, "inchy")).toBe("127/50");
        expect(again.getAllUserDeclared().get("inchy" as UnitIdentifier)!.getRight("").equals(m.getAllUserDeclared().get("inchy" as UnitIdentifier)!.getRight(""))).toBe(true);
    });

    test("the text isn't part of equality: 0.25 and 1/4 are the same unit", () =>
    {
        const a = new UnitManager();
        a.loadUserUnits("@UNIT q \"Q\" = 0.25 * kg\n");
        const b = new UnitManager();
        b.loadUserUnits("@UNIT q \"Q\" = 1/4 * kg\n");
        expect(a.getAllUserDeclared().get("q" as UnitIdentifier)!.getRight("").equals(b.getAllUserDeclared().get("q" as UnitIdentifier)!.getRight(""))).toBe(true);
    });
});
