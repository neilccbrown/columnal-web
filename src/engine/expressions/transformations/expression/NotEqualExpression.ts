// Port of xyz.columnal.transformations.expression.NotEqualExpression (expressions module).
import { StyledString } from "../../../utility-error/styled/StyledString.js";
import { DataTypeUtility } from "../../../types/data/datatype/DataTypeUtility.js";
import { TypeExp } from "../../../types/typeExp/TypeExps.js";
import { Pair } from "../../../utility-adt/utility/adt/Pair.js";
import { Utility } from "../../../utility/utility/Utility.js";
import type { Value } from "../../../utility/utility/Value.js";
import type { ErrorAndTypeRecorder } from "./ErrorAndTypeRecorder.js";
import { BinaryOpExpression, CallExpression, EqualExpression, Expression, IdentExpression, MatchAnythingExpression, NaryOpExpression, PlusMinusPatternExpression } from "./Expressions.js";
import { QuickFix } from "./QuickFix.js";
import { ExpressionUtil } from "./ExpressionUtil.js";
import type { TypeState } from "./TypeState.js";
import type { ExpressionVisitor } from "./visitor/ExpressionVisitor.js";

/**
 * Created by neil on 30/11/2016.
 */
export class NotEqualExpression extends BinaryOpExpression
{
    public constructor(lhs: Expression, rhs: Expression)
    {
        super(lhs, rhs);
    }

    protected override saveOp(): string
    {
        return "<>";
    }

    // PORT-NOTE (Java had a TODO to add this quick fix): a pattern (_, a new variable, a +- pattern) as an operand
    // isn't allowed in <>, which would otherwise only say that the pattern isn't valid outside a pattern
    public override check(dataLookup: Expression.ColumnLookup, typeState: TypeState, kind: Expression.ExpressionKind, locationInfo: Expression.LocationInfo, onError: ErrorAndTypeRecorder): Expression.CheckedExp | null
    {
        if (NotEqualExpression.isPattern(this.lhs) || NotEqualExpression.isPattern(this.rhs))
        {
            onError.recordError(this, StyledString.s("Patterns not allowed in <>.  Use not(... =~ ...) instead"));
            // (The pattern is the right-hand side of =~)
            const patternOnLeft = NotEqualExpression.isPattern(this.lhs) && !NotEqualExpression.isPattern(this.rhs);
            const lhs = patternOnLeft ? this.rhs : this.lhs;
            const rhs = patternOnLeft ? this.lhs : this.rhs;
            const functionLookup = typeState.getFunctionLookup();
            onError.recordQuickFixes(this, [new QuickFix<Expression>("fix.notMatch", this, () => new CallExpression(functionLookup, "not", new EqualExpression([lhs, rhs], true)))]);
            return null;
        }
        return super.check(dataLookup, typeState, kind, locationInfo, onError);
    }

    private static isPattern(expression: Expression): boolean
    {
        return expression instanceof MatchAnythingExpression || expression instanceof PlusMinusPatternExpression || (expression instanceof IdentExpression && expression.isVarDeclaration());
    }

    public override checkBinaryOp(_data: Expression.ColumnLookup, state: TypeState, _kind: Expression.ExpressionKind, onError: ErrorAndTypeRecorder): Expression.CheckedExp | null
    {
        const lhsType = this.lhsType!;
        const rhsType = this.rhsType!;
        if (!lhsType.requireEquatable(this.lhs, onError) || !rhsType.requireEquatable(this.rhs, onError))
            return null;
        if (onError.recordError(this, TypeExp.unifyTypes(lhsType.typeExp, rhsType.typeExp)) === null)
        {
            const expressionTypes = [lhsType.typeExp, rhsType.typeExp];
            onError.recordQuickFixes(this.lhs, ExpressionUtil.getFixesForMatchingNumericUnits(state, new NaryOpExpression.TypeProblemDetails(expressionTypes, [this.lhs, this.rhs], 0)));
            onError.recordQuickFixes(this.rhs, ExpressionUtil.getFixesForMatchingNumericUnits(state, new NaryOpExpression.TypeProblemDetails(expressionTypes, [this.lhs, this.rhs], 1)));
            return null;
        }
        return new Expression.CheckedExp(onError.recordTypeNN(this, TypeExp.bool(this)), state);
    }

    protected override getOperandKinds(): Pair<Expression.ExpressionKind, Expression.ExpressionKind>
    {
        // We could offer a <>~ operator -- but we don't at the moment:
        return new Pair(Expression.ExpressionKind.EXPRESSION, Expression.ExpressionKind.EXPRESSION);
    }

    public override getValueBinaryOp(lhsValue: Expression.ValueResult, rhsValue: Expression.ValueResult): Value
    {
        return DataTypeUtility.value(0 !== Utility.compareValues(lhsValue.value, rhsValue.value));
    }

    public override copy(replaceLHS: Expression | null, replaceRHS: Expression | null): BinaryOpExpression
    {
        return new NotEqualExpression(replaceLHS === null ? this.lhs : replaceLHS, replaceRHS === null ? this.rhs : replaceRHS);
    }

    protected override argLocationInfo(): Expression.LocationInfo
    {
        return Expression.LocationInfo.UNIT_CONSTRAINED;
    }

    public override visit<T>(visitor: ExpressionVisitor<T>): T
    {
        return visitor.notEqual(this, this.lhs, this.rhs);
    }
}
