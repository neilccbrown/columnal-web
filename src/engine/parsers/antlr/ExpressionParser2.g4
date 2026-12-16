// Ported from the Java original: rule "match" renamed to "matchExpression" and rule "terminal" to "terminalExpression" (TypeScript cannot overload Parser.match or ParseTreeVisitor.visitTerminal).
// Also, the operator rules are left-factored (see the port change at addSubtractRest), and a call's arguments are optional (at callExpression).
parser grammar ExpressionParser2;

options { tokenVocab = ExpressionLexer2; }

singleIdent : IDENT;
namespace: singleIdent SCOPE SCOPE;
ident : namespace? singleIdent (SCOPE singleIdent)*;

numericLiteral : ADD_OR_SUBTRACT? NUMBER CURLIED?;
stringLiteral : RAW_STRING;
booleanLiteral : TRUE | FALSE;
unfinished : UNFINISHED RAW_STRING;

any : ANYTHING;

implicitLambdaParam : IMPLICIT_LAMBDA_PARAM;
customLiteralExpression : CUSTOM_LITERAL;


// newVariable only valid in pattern matches, but that's done in semantic check, not syntactic:
// Similar,y constructor may need an argument, but that's sorted out in type checking.
terminalExpression : ident | numericLiteral | stringLiteral | booleanLiteral | any | implicitLambdaParam | customLiteralExpression | unfinished;

// Could have units in ops:
//plusMinusExpression :  expression PLUS_MINUS UNIT? expression (PLUS_MINUS expression)*;
//timesExpression :  expression TIMES UNIT? expression (TIMES expression)*;
//divideExpression :  expression DIVIDE UNIT? expression;

// Port change: each operator's rule is what follows its first operand, which topLevelExpression parses
// before it.  Java's rules (addSubtractExpression : expression (ADD_OR_SUBTRACT expression)+, and so on,
// with compoundExpression choosing between them) each began with the first operand, so choosing an
// operator, or none, meant looking ahead past the whole first operand.  With operands nested in
// operands, that took time and memory (in the parser's shared prediction cache, which kept it) that
// grew with the expression's length times its depth: seconds, and hundreds of megabytes, for a long
// expression.  Here each choice is made on the operator's own token.  (Accepting the same text.)
addSubtractRest : (ADD_OR_SUBTRACT expression)+;
timesRest : (TIMES expression)+;
divideRest : DIVIDE expression;
raisedRest : RAISEDTO expression;
equalRest : (EQUALITY expression)+ | (EQUALITY_PATTERN expression);
notEqualRest : NON_EQUALITY expression;
lessThanRest : (LESS_THAN expression)+;
greaterThanRest : (GREATER_THAN expression)+;
andRest : (AND expression)+;
orRest : (OR expression)+;
plusMinusRest : PLUS_MINUS expression;
stringConcatRest : (STRING_CONCAT expression)+;
fieldAccessRest : FIELD_ACCESS expression;
operatorRest : addSubtractRest | timesRest | divideRest | raisedRest | equalRest | notEqualRest | lessThanRest | greaterThanRest | andRest | orRest | plusMinusRest | stringConcatRest | fieldAccessRest;
ifThenElseExpression : IF topLevelExpression THEN topLevelExpression ELSE topLevelExpression ENDIF;
anyOperator : ADD_OR_SUBTRACT | TIMES | DIVIDE | RAISEDTO | EQUALITY | NON_EQUALITY | LESS_THAN | GREATER_THAN | AND | OR | PLUS_MINUS | COMMA;

invalidOpItem : expression;
invalidOpExpression : INVALIDOPS OPEN_BRACKET (invalidOpItem (COMMA invalidOpItem)*)? CLOSE_BRACKET;

callTarget : ident | unfinished;
// Port change: the arguments are optional (Java's needed one, but a call with none is saved as f()):
callExpression : CALL callTarget OPEN_BRACKET (topLevelExpression (COMMA topLevelExpression)*)? CLOSE_BRACKET;

recordExpression : OPEN_BRACKET singleIdent COLON topLevelExpression (COMMA singleIdent COLON topLevelExpression)* CLOSE_BRACKET;
arrayExpression : OPEN_SQUARE (topLevelExpression (COMMA topLevelExpression)*)? CLOSE_SQUARE;

pattern : topLevelExpression (CASEGUARD topLevelExpression)?;

/* Single argument, matched once as variable name or tuple pattern */
// functionArg : (newVariable | patternTuple) COLON expression;
/* Single argument, matched by multiple cases (equivalent to FUNCTION x : @match x) */
// functionCase : matchClause+;
//function: FUNCTION (functionArg | functionCase);

matchClause : CASE pattern (ORCASE pattern)* THEN topLevelExpression;
matchExpression : MATCH topLevelExpression matchClause+ ENDMATCH;

lambdaExpression : FUNCTION OPEN_BRACKET topLevelExpression (COMMA topLevelExpression)* CLOSE_BRACKET THEN topLevelExpression ENDFUNCTION;

hasTypeExpression : ident HAS_TYPE customLiteralExpression;
definition : (expression EQUALITY expression) | hasTypeExpression;
defineExpression: DEFINE definition (COMMA definition)* THEN topLevelExpression ENDDEFINE;

bracketedExpression : OPEN_BRACKET topLevelExpression CLOSE_BRACKET;
// callExpression doesn't need brackets because the constructor means it's identifiable from its left token.  Same for fixTypeExpression and constructor
expression : bracketedExpression | terminalExpression | callExpression | recordExpression | arrayExpression | ifThenElseExpression | matchExpression | defineExpression | lambdaExpression | invalidOpExpression;
topLevelExpression : expression /* includes terminalExpression */ operatorRest?;

completeExpression: topLevelExpression EOF;

completeBooleanLiteral : booleanLiteral EOF;
completeNumber : NUMBER EOF;
