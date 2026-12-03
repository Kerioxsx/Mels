"""Lexer, parser and static checks for Jeroo's Python-style language.

A line-for-line port of crates/jeroo-core/src/{lexer,parser}.rs. The two
must accept the same programs and report errors on the same lines; the
differential suite (tools/diff_sims.py) enforces that.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional, Union

from .island import DIRS, RELS

MAX_JEROOS = 4
I64_MAX = 2**63 - 1

ACTIONS = ("hop", "turn", "pick", "plant", "toss", "give")
SENSORS = ("hasFlower", "isFacing", "isFlower", "isNet", "isWater", "isJeroo", "isClear")
KEYWORDS = ("def", "if", "elif", "else", "while", "not", "and", "or", "self", "Jeroo")


class CompileError(Exception):
    def __init__(self, line: int, col: int, message: str) -> None:
        super().__init__(f"line {line}: {message}")
        self.line = line
        self.col = col
        self.message = message

    def to_json(self) -> dict:
        return {"message": self.message, "span": {"col": self.col, "line": self.line}}


# ---------------------------------------------------------------- tokens

NAME, INT, LPAREN, RPAREN, COMMA, COLON, DOT, ASSIGN, NEWLINE, INDENT, DEDENT, ATPY, ATAT, EOF = (
    "NAME", "INT", "(", ")", ",", ":", ".", "=", "NEWLINE", "INDENT", "DEDENT", "@PYTHON", "@@", "EOF",
)


@dataclass
class Token:
    kind: str
    value: Union[str, int, None]
    line: int
    col: int

    def same(self, kind: str, value=None) -> bool:
        return self.kind == kind and (value is None or self.value == value)


def describe(t: Token) -> str:
    k = t.kind
    if k in (NAME, INT):
        return f"`{t.value}`"
    return {
        LPAREN: "`(`", RPAREN: "`)`", COMMA: "`,`", COLON: "`:`", DOT: "`.`", ASSIGN: "`=`",
        NEWLINE: "end of line", INDENT: "an indented block", DEDENT: "end of the indented block",
        ATPY: "`@PYTHON`", ATAT: "`@@`", EOF: "end of file",
    }[k]


def _is_digit(c: str) -> bool:
    return "0" <= c <= "9"


def _is_alpha(c: str) -> bool:
    return ("a" <= c <= "z") or ("A" <= c <= "Z")


def lex(src: str) -> tuple[list[Token], list[int], list[tuple[int, int]]]:
    if src.startswith("﻿"):
        src = src[1:]
    out: list[Token] = []
    comment_lines: list[int] = []
    indent_widths: list[tuple[int, int]] = []
    indents = [0]
    depth = 0
    last_line = 1

    def close(width: int, line: int) -> None:
        while indents[-1] > width:
            indents.pop()
            out.append(Token(DEDENT, None, line, 1))

    for idx, raw in enumerate(src.split("\n")):
        line_no = idx + 1
        last_line = line_no
        line = raw[:-1] if raw.endswith("\r") else raw
        trimmed = line.strip()

        if depth == 0:
            if trimmed in ("@PYTHON", "@@"):
                if line[:1].isspace():
                    raise CompileError(line_no, 1, f"`{trimmed}` must start at the beginning of the line")
                close(0, line_no)
                out.append(Token(ATPY if trimmed == "@PYTHON" else ATAT, None, line_no, 1))
                continue
            if trimmed == "" or trimmed.startswith("#"):
                if trimmed.startswith("#"):
                    comment_lines.append(line_no)
                continue
            width = 0
            for ch in line:
                if ch == " ":
                    width += 1
                elif ch == "\t":
                    raise CompileError(line_no, width + 1, "tab character in indentation; indent with four spaces")
                else:
                    break
            cur = indents[-1]
            if width > cur:
                indents.append(width)
                indent_widths.append((line_no, width - cur))
                out.append(Token(INDENT, None, line_no, 1))
            elif width < cur:
                if width not in indents:
                    raise CompileError(line_no, 1, "this line's indentation does not match any enclosing block")
                close(width, line_no)

        chars = line
        i = 0
        n = len(chars)
        while i < n:
            ch = chars[i]
            col = i + 1
            if ch in " \t":
                i += 1
            elif ch == "#":
                comment_lines.append(line_no)
                break
            elif ch == "(":
                depth += 1
                out.append(Token(LPAREN, None, line_no, col))
                i += 1
            elif ch == ")":
                if depth == 0:
                    raise CompileError(line_no, col, "unmatched `)`")
                depth -= 1
                out.append(Token(RPAREN, None, line_no, col))
                i += 1
            elif ch == ",":
                out.append(Token(COMMA, None, line_no, col))
                i += 1
            elif ch == ":":
                out.append(Token(COLON, None, line_no, col))
                i += 1
            elif ch == ".":
                out.append(Token(DOT, None, line_no, col))
                i += 1
            elif ch == "=":
                if i + 1 < n and chars[i + 1] == "=":
                    raise CompileError(line_no, col, "`==` comparisons are not part of Jeroo; use a sensor such as isFacing(NORTH)")
                out.append(Token(ASSIGN, None, line_no, col))
                i += 1
            elif ch == ";":
                raise CompileError(line_no, col, "semicolons are not allowed; put each statement on its own line")
            elif _is_digit(ch):
                start = i
                while i < n and _is_digit(chars[i]):
                    i += 1
                v = int(chars[start:i])
                if v > I64_MAX:
                    raise CompileError(line_no, col, "number is too large")
                out.append(Token(INT, v, line_no, col))
            elif _is_alpha(ch) or ch == "_":
                start = i
                while i < n and (_is_alpha(chars[i]) or _is_digit(chars[i]) or chars[i] == "_"):
                    i += 1
                out.append(Token(NAME, chars[start:i], line_no, col))
            elif ch == "-":
                raise CompileError(line_no, col, "negative numbers and subtraction are not part of Jeroo")
            else:
                raise CompileError(line_no, col, f"unexpected character {_rust_char_debug(ch)}")
        if depth == 0:
            out.append(Token(NEWLINE, None, line_no, len(chars) + 1))
    if depth > 0:
        raise CompileError(last_line, 1, "missing `)` before end of file")
    close(0, last_line)
    out.append(Token(EOF, None, last_line, 1))
    return out, comment_lines, indent_widths


def _rust_char_debug(c: str) -> str:
    # Rust's {:?} for a char: single quotes, escapes for quote/backslash/controls.
    esc = {"'": "\\'", "\\": "\\\\", "\n": "\\n", "\r": "\\r", "\t": "\\t", "\0": "\\0"}
    if c in esc:
        return f"'{esc[c]}'"
    if ord(c) < 0x20 or ord(c) == 0x7F:
        return f"'\\u{{{ord(c):x}}}'"
    return f"'{c}'"


# ---------------------------------------------------------------- AST

@dataclass
class Ctor:
    row: int
    col: int
    dir: str
    flowers: int
    form: str  # empty | flowers | row_col | row_col_dir | row_col_flowers | row_col_dir_flowers


@dataclass
class Action:
    name: str  # hop turn pick plant toss give call
    n: Optional[int] = None  # hop(n)
    rel: Optional[str] = None  # turn / give direction
    method: Optional[str] = None  # call


@dataclass
class Sense:
    target: Optional[str]  # None means self
    sensor: str
    arg: Optional[str]
    line: int


@dataclass
class Not:
    inner: "Cond"


@dataclass
class And:
    left: "Cond"
    right: "Cond"


@dataclass
class Or:
    left: "Cond"
    right: "Cond"


Cond = Union[Sense, Not, And, Or]


@dataclass
class Create:
    var: str
    ctor: Ctor
    line: int


@dataclass
class Do:
    target: Optional[str]  # None means self
    action: Action
    line: int


@dataclass
class Branch:
    cond: Cond
    body: list
    line: int


@dataclass
class If:
    branches: list
    else_body: Optional[list]
    else_line: Optional[int]

    @property
    def line(self) -> int:
        return self.branches[0].line


@dataclass
class While:
    cond: Cond
    body: list
    line: int


Stmt = Union[Create, Do, If, While]


@dataclass
class Method:
    name: str
    line: int
    body: list


@dataclass
class Program:
    methods: list
    main: list
    layout: str
    comment_lines: list = field(default_factory=list)
    odd_indent_lines: list = field(default_factory=list)

    def method(self, name: str) -> Optional[Method]:
        for m in self.methods:
            if m.name == name:
                return m
        return None


# ---------------------------------------------------------------- parser

METHOD, MAIN = "method", "main"


def parse(src: str) -> Program:
    tokens, comments, widths = lex(src)
    p = _Parser(tokens)
    prog = p.program()
    prog.comment_lines = comments
    prog.odd_indent_lines = [l for (l, w) in widths if w != 4]
    _check(prog)
    return prog


class _Parser:
    def __init__(self, toks: list[Token]) -> None:
        self.toks = toks
        self.pos = 0

    def peek(self) -> Token:
        return self.toks[self.pos]

    def peek_at(self, n: int) -> Token:
        return self.toks[min(self.pos + n, len(self.toks) - 1)]

    def bump(self) -> Token:
        t = self.toks[self.pos]
        if self.pos < len(self.toks) - 1:
            self.pos += 1
        return t

    def is_name(self, s: str) -> bool:
        return self.peek().same(NAME, s)

    def err(self, msg: str):
        t = self.peek()
        raise CompileError(t.line, t.col, msg)

    def expect(self, kind: str, what: str) -> Token:
        if self.peek().kind == kind:
            return self.bump()
        self.err(f"expected {what} but found {describe(self.peek())}")

    def name(self, what: str) -> tuple[str, int, int]:
        t = self.peek()
        if t.kind == NAME:
            self.bump()
            return t.value, t.line, t.col
        self.err(f"expected {what} but found {describe(t)}")

    def skip_newlines(self) -> None:
        while self.peek().kind == NEWLINE:
            self.bump()

    def program(self) -> Program:
        self.skip_newlines()
        if self.peek().kind == ATPY:
            self.bump()
            self.skip_newlines()
            methods = []
            while self.is_name("def"):
                methods.append(self.defn())
                self.skip_newlines()
            k = self.peek().kind
            if k == ATAT:
                self.bump()
            elif k == EOF:
                self.err("missing `@@` line between the methods and the main section")
            else:
                self.err(f"only method definitions may appear between `@PYTHON` and `@@`, found {describe(self.peek())}")
            main = self.stmts_until_eof(MAIN)
            return Program(methods, main, "native")
        if self.peek().kind == ATAT:
            self.bump()
            main = self.stmts_until_eof(MAIN)
            return Program([], main, "native")

        methods = []
        def_main = None
        bare = []
        while True:
            self.skip_newlines()
            t = self.peek()
            if t.kind == EOF:
                break
            if t.kind in (ATAT, ATPY):
                self.err("`@PYTHON` must be the first line and `@@` must follow the methods")
            if t.same(NAME, "def"):
                if self.peek_at(1).same(NAME, "main") and self.peek_at(3).kind == RPAREN:
                    line = t.line
                    if def_main is not None:
                        self.err("`main` is defined twice")
                    self.bump()
                    self.bump()
                    self.expect(LPAREN, "`(`")
                    self.expect(RPAREN, "`)`")
                    self.expect(COLON, "a colon after `def main()`")
                    def_main = self.block(MAIN, line)
                else:
                    methods.append(self.defn())
            elif t.same(NAME, "main") and self.peek_at(1).kind == LPAREN:
                self.bump()
                self.expect(LPAREN, "`(`")
                self.expect(RPAREN, "`)`")
                self.expect(NEWLINE, "end of line")
            else:
                bare.append(self.stmt(MAIN))
        if def_main is not None:
            if bare:
                raise CompileError(bare[0].line, 1, "statements outside `def main()`; move them into main")
            return Program(methods, def_main, "def_main")
        return Program(methods, bare, "bare")

    def defn(self) -> Method:
        line = self.peek().line
        self.bump()
        name, nl, nc = self.name("a method name after `def`")
        if name in ACTIONS or name in SENSORS or name in KEYWORDS:
            raise CompileError(nl, nc, f"`{name}` is a built-in name and cannot be used for a method")
        self.expect(LPAREN, "`(` after the method name")
        if not self.is_name("self"):
            self.err(f"method `{name}` must take exactly one parameter, `self`: def {name}(self):")
        self.bump()
        if self.peek().kind != RPAREN:
            self.err(f"method `{name}` must take exactly one parameter, `self`: def {name}(self):")
        self.bump()
        if self.peek().kind != COLON:
            self.err(f"missing colon after `def {name}(self)`")
        self.bump()
        body = self.block(METHOD, line)
        return Method(name, line, body)

    def block(self, ctx: str, header_line: int) -> list:
        if self.peek().kind != NEWLINE:
            self.err("put the body on the next line, indented four spaces")
        self.bump()
        if self.peek().kind != INDENT:
            raise CompileError(header_line, 1, f"expected an indented block after line {header_line}")
        self.bump()
        body = []
        while self.peek().kind not in (DEDENT, EOF):
            body.append(self.stmt(ctx))
            self.skip_newlines()
        if self.peek().kind == DEDENT:
            self.bump()
        return body

    def stmts_until_eof(self, ctx: str) -> list:
        v = []
        while True:
            self.skip_newlines()
            t = self.peek()
            if t.kind == EOF:
                break
            if t.kind == INDENT:
                self.err("unexpected indentation in the main section")
            if t.same(NAME, "def"):
                self.err("methods must be defined above the `@@` line")
            v.append(self.stmt(ctx))
        return v

    def stmt(self, ctx: str):
        t = self.peek()
        if t.kind != NAME:
            self.err(f"expected a statement but found {describe(t)}")
        word = t.value
        line = t.line
        if word == "if":
            return self.if_stmt(ctx)
        if word == "while":
            self.bump()
            cond = self.cond(ctx)
            if self.peek().kind != COLON:
                self.err("missing colon after `while` condition")
            self.bump()
            body = self.block(ctx, line)
            return While(cond, body, line)
        if word == "elif":
            self.err("`elif` without a matching `if`")
        if word == "else":
            self.err("`else` without a matching `if`")
        if word == "def":
            self.err("methods cannot be defined inside another block")
        if word == "for":
            self.err("`for` loops are not part of Jeroo; use `while`")
        if word in ("return", "pass", "break", "continue", "import", "print"):
            self.err(f"`{word}` is not part of the Jeroo language")
        if word == "self":
            if ctx == MAIN:
                self.err("`self` can only be used inside a method; call methods on a Jeroo by name")
            self.bump()
            action = self.call_tail()
            self.end_line()
            return Do(None, action, line)
        nxt = self.peek_at(1).kind
        if nxt == ASSIGN:
            if ctx == METHOD:
                self.err("Jeroos can only be created in the main section, not inside a method")
            self.bump()
            self.bump()
            ctor = self.ctor()
            self.end_line()
            return Create(word, ctor, line)
        if nxt == DOT:
            if ctx == METHOD:
                self.err(f"inside a method, use `self.` instead of `{word}.`")
            self.bump()
            action = self.call_tail()
            self.end_line()
            return Do(word, action, line)
        if nxt == LPAREN:
            hint = "self" if ctx == METHOD else "jerooName"
            self.err(f"`{word}()` must be called on a Jeroo, like `{hint}.{word}()`")
        self.err(f"unexpected `{word}` at the start of a statement")

    def end_line(self) -> None:
        k = self.peek().kind
        if k in (NEWLINE, EOF):
            if k == NEWLINE:
                self.bump()
            return
        self.err(f"expected end of line but found {describe(self.peek())}")

    def if_stmt(self, ctx: str) -> If:
        branches = []
        line = self.peek().line
        self.bump()
        cond = self.cond(ctx)
        if self.peek().kind != COLON:
            self.err("missing colon after `if` condition")
        self.bump()
        branches.append(Branch(cond, self.block(ctx, line), line))
        else_body = None
        else_line = None
        while True:
            self.skip_newlines()
            if self.is_name("elif"):
                line = self.peek().line
                self.bump()
                cond = self.cond(ctx)
                if self.peek().kind != COLON:
                    self.err("missing colon after `elif` condition")
                self.bump()
                branches.append(Branch(cond, self.block(ctx, line), line))
            elif self.is_name("else"):
                line = self.peek().line
                self.bump()
                if self.peek().kind != COLON:
                    self.err("missing colon after `else`")
                self.bump()
                else_body = self.block(ctx, line)
                else_line = line
                break
            else:
                break
        return If(branches, else_body, else_line)

    def args(self) -> list[tuple[str, Union[int, str], int, int]]:
        """Returns (kind, value, line, col) with kind 'int' or 'name'."""
        self.expect(LPAREN, "`(`")
        v = []
        if self.peek().kind == RPAREN:
            self.bump()
            return v
        while True:
            t = self.peek()
            if t.kind == INT:
                self.bump()
                v.append(("int", t.value, t.line, t.col))
            elif t.kind == NAME:
                self.bump()
                v.append(("name", t.value, t.line, t.col))
            else:
                self.err(f"expected an argument but found {describe(t)}")
            k = self.peek().kind
            if k == COMMA:
                self.bump()
            elif k == RPAREN:
                self.bump()
                break
            else:
                self.err(f"expected `,` or `)` but found {describe(self.peek())}")
        return v

    def ctor(self) -> Ctor:
        if not self.is_name("Jeroo"):
            self.err("only Jeroos can be created: name = Jeroo(row, column, DIRECTION, flowers)")
        t = self.peek()
        self.bump()
        args = self.args()

        def num(a, what):
            if a[0] == "int":
                return a[1]
            raise CompileError(a[2], a[3], f"expected {what} (a number) but found `{a[1]}`")

        def direction(a):
            if a[0] == "name":
                if a[1] in DIRS:
                    return a[1]
                raise CompileError(a[2], a[3], f"`{a[1]}` is not a direction; use NORTH, EAST, SOUTH or WEST")
            raise CompileError(a[2], a[3], f"expected a direction but found `{a[1]}`")

        c = Ctor(0, 0, "EAST", 0, "empty")
        n = len(args)
        if n == 0:
            pass
        elif n == 1:
            c.flowers = num(args[0], "a flower count")
            c.form = "flowers"
        elif n == 2:
            c.row = num(args[0], "a row")
            c.col = num(args[1], "a column")
            c.form = "row_col"
        elif n == 3:
            c.row = num(args[0], "a row")
            c.col = num(args[1], "a column")
            if args[2][0] == "name":
                c.dir = direction(args[2])
                c.form = "row_col_dir"
            else:
                c.flowers = args[2][1]
                c.form = "row_col_flowers"
        elif n == 4:
            c.row = num(args[0], "a row")
            c.col = num(args[1], "a column")
            c.dir = direction(args[2])
            c.flowers = num(args[3], "a flower count")
            c.form = "row_col_dir_flowers"
        else:
            raise CompileError(t.line, t.col, "Jeroo() takes at most four arguments: row, column, direction, flowers")
        return c

    def call_tail(self) -> Action:
        self.expect(DOT, "`.`")
        name, nl, nc = self.name("a method name")
        if name in SENSORS:
            raise CompileError(nl, nc, f"`{name}()` is a condition; use it in an `if` or `while`")
        args = self.args()

        def rel(what, allowed):
            if len(args) != 1:
                raise CompileError(nl, nc, f"`{name}()` needs one argument: {what}")
            k, v, al, ac = args[0]
            if k == "name":
                if v in allowed:
                    return v
                raise CompileError(al, ac, f"`{name}()` takes {what}, not `{v}`")
            raise CompileError(al, ac, f"`{name}()` takes {what}, not `{v}`")

        def none(a):
            if not args:
                return a
            raise CompileError(nl, nc, f"`{name}()` takes no arguments")

        if name == "hop":
            if not args:
                return Action("hop")
            if len(args) == 1 and args[0][0] == "int":
                if args[0][1] < 1:
                    raise CompileError(args[0][2], args[0][3], "hop(n) needs a positive number")
                return Action("hop", n=args[0][1])
            raise CompileError(nl, nc, "hop() takes nothing or one positive number")
        if name == "turn":
            return Action("turn", rel=rel("LEFT or RIGHT", ("LEFT", "RIGHT")))
        if name in ("pick", "plant", "toss"):
            return none(Action(name))
        if name == "give":
            return Action("give", rel=rel("LEFT, RIGHT or AHEAD", ("LEFT", "RIGHT", "AHEAD")))
        return none(Action("call", method=name))

    def cond(self, ctx: str):
        left = self.cond_and(ctx)
        while self.is_name("or"):
            self.bump()
            left = Or(left, self.cond_and(ctx))
        return left

    def cond_and(self, ctx: str):
        left = self.cond_not(ctx)
        while self.is_name("and"):
            self.bump()
            left = And(left, self.cond_not(ctx))
        return left

    def cond_not(self, ctx: str):
        if self.is_name("not"):
            self.bump()
            return Not(self.cond_not(ctx))
        if self.peek().kind == LPAREN:
            self.bump()
            c = self.cond(ctx)
            self.expect(RPAREN, "`)`")
            return c
        return self.sense(ctx)

    def sense(self, ctx: str) -> Sense:
        tname, tl, tc = self.name("a condition such as self.isClear(AHEAD)")
        if tname == "self":
            if ctx == MAIN:
                raise CompileError(tl, tc, "`self` can only be used inside a method")
            target = None
        else:
            if ctx == METHOD:
                raise CompileError(tl, tc, f"inside a method, use `self.` instead of `{tname}.`")
            if tname in KEYWORDS or tname in ("True", "False"):
                raise CompileError(tl, tc, f"expected a condition such as self.isClear(AHEAD), found `{tname}`")
            target = tname
        self.expect(DOT, "`.`")
        name, nl, nc = self.name("a sensor name")
        if name in ACTIONS:
            raise CompileError(nl, nc, f"`{name}()` is an action, not a condition")
        args = self.args()

        def one(allowed):
            if len(args) == 1 and args[0][0] == "name":
                v = args[0][1]
                if v in allowed:
                    return v
                raise CompileError(args[0][2], args[0][3], f"`{name}()` takes {', '.join(allowed)}, not `{v}`")
            raise CompileError(nl, nc, f"`{name}()` needs one argument: {', '.join(allowed)}")

        rels = ("AHEAD", "LEFT", "RIGHT")
        if name == "hasFlower":
            if args:
                raise CompileError(nl, nc, "`hasFlower()` takes no arguments")
            arg = None
        elif name == "isFacing":
            arg = one(("NORTH", "EAST", "SOUTH", "WEST"))
        elif name == "isFlower":
            arg = one(("AHEAD", "LEFT", "RIGHT", "HERE"))
        elif name in ("isNet", "isWater", "isJeroo", "isClear"):
            arg = one(rels)
        else:
            raise CompileError(nl, nc, f"`{name}` is not a sensor")
        return Sense(target, name, arg, tl)


# ---------------------------------------------------------------- checks

def _check(prog: Program) -> None:
    names: dict[str, int] = {}
    for m in prog.methods:
        if m.name in names:
            raise CompileError(m.line, 1, f"method `{m.name}` is already defined on line {names[m.name]}")
        names[m.name] = m.line
    for m in prog.methods:
        _check_calls(m.body, names)
    _check_calls(prog.main, names)
    _check_main(prog.main, set(), [0], 0)


def _check_calls(body: list, methods: dict) -> None:
    for s in body:
        if isinstance(s, Do) and s.action.name == "call":
            if s.action.method not in methods:
                raise CompileError(s.line, 1, f"method `{s.action.method}` is not defined")
        elif isinstance(s, If):
            for b in s.branches:
                _check_calls(b.body, methods)
            if s.else_body is not None:
                _check_calls(s.else_body, methods)
        elif isinstance(s, While):
            _check_calls(s.body, methods)


def _check_cond_vars(c, declared: set) -> None:
    if isinstance(c, Not):
        _check_cond_vars(c.inner, declared)
    elif isinstance(c, (And, Or)):
        _check_cond_vars(c.left, declared)
        _check_cond_vars(c.right, declared)
    elif c.target is not None and c.target not in declared:
        raise CompileError(c.line, 1, f"`{c.target}` is not a Jeroo; create it first with {c.target} = Jeroo(...)")


def _check_main(body: list, declared: set, creates: list, depth: int) -> None:
    for s in body:
        if isinstance(s, Create):
            if depth > 0:
                raise CompileError(s.line, 1, "create Jeroos at the top level of the main section, not inside if or while")
            if s.var in KEYWORDS or s.var in ACTIONS or s.var in SENSORS:
                raise CompileError(s.line, 1, f"`{s.var}` is a reserved name")
            if s.var in declared:
                raise CompileError(s.line, 1, f"Jeroo `{s.var}` is already created")
            declared.add(s.var)
            creates[0] += 1
            if creates[0] > MAX_JEROOS:
                raise CompileError(s.line, 1, f"at most {MAX_JEROOS} Jeroos are allowed on an island")
        elif isinstance(s, Do):
            if s.target is not None and s.target not in declared:
                raise CompileError(s.line, 1, f"`{s.target}` is not a Jeroo; create it first with {s.target} = Jeroo(...)")
        elif isinstance(s, If):
            for b in s.branches:
                _check_cond_vars(b.cond, declared)
                _check_main(b.body, declared, creates, depth + 1)
            if s.else_body is not None:
                _check_main(s.else_body, declared, creates, depth + 1)
        elif isinstance(s, While):
            _check_cond_vars(s.cond, declared)
            _check_main(s.body, declared, creates, depth + 1)

# Keep RELS imported for callers that validate directions.
__all__ = ["parse", "lex", "CompileError", "Program", "RELS"]
