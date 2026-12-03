//! Tokenizer for Jeroo's Python-style language, with Python indentation
//! rules (INDENT / DEDENT tokens). `@PYTHON` and `@@` lines become marker
//! tokens. `#` comments are skipped but counted so the linter can reject them.

use crate::error::{CompileError, Span};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Tok {
    Name(String),
    Int(i64),
    LParen,
    RParen,
    Comma,
    Colon,
    Dot,
    Assign,
    Newline,
    Indent,
    Dedent,
    AtPython,
    AtAt,
    Eof,
}

impl Tok {
    pub fn describe(&self) -> String {
        match self {
            Tok::Name(n) => format!("`{n}`"),
            Tok::Int(i) => format!("`{i}`"),
            Tok::LParen => "`(`".into(),
            Tok::RParen => "`)`".into(),
            Tok::Comma => "`,`".into(),
            Tok::Colon => "`:`".into(),
            Tok::Dot => "`.`".into(),
            Tok::Assign => "`=`".into(),
            Tok::Newline => "end of line".into(),
            Tok::Indent => "an indented block".into(),
            Tok::Dedent => "end of the indented block".into(),
            Tok::AtPython => "`@PYTHON`".into(),
            Tok::AtAt => "`@@`".into(),
            Tok::Eof => "end of file".into(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Token {
    pub tok: Tok,
    pub span: Span,
}

#[derive(Debug, Clone, Default)]
pub struct LexInfo {
    /// Lines (1-based) that contained a `#` comment.
    pub comment_lines: Vec<u32>,
    /// Indent widths seen (in spaces), for the four-space style lint.
    pub indent_widths: Vec<(u32, usize)>,
}

pub fn lex(src: &str) -> Result<(Vec<Token>, LexInfo), CompileError> {
    let src = src.strip_prefix('\u{feff}').unwrap_or(src);
    let mut out = Vec::new();
    let mut info = LexInfo::default();
    let mut indents: Vec<usize> = vec![0];
    let mut depth = 0usize; // parenthesis depth; newlines inside parens are joined
    let mut last_line = 1u32;

    for (idx, raw) in src.split('\n').enumerate() {
        let line_no = idx as u32 + 1;
        last_line = line_no;
        let line = raw.strip_suffix('\r').unwrap_or(raw);
        let trimmed = line.trim();

        if depth == 0 {
            if trimmed == "@PYTHON" || trimmed == "@@" {
                if line.starts_with(char::is_whitespace) {
                    return Err(CompileError::new(
                        Span::new(line_no, 1),
                        format!("`{trimmed}` must start at the beginning of the line"),
                    ));
                }
                close_indents(&mut indents, 0, line_no, &mut out);
                let tok = if trimmed == "@PYTHON" {
                    Tok::AtPython
                } else {
                    Tok::AtAt
                };
                out.push(Token {
                    tok,
                    span: Span::new(line_no, 1),
                });
                continue;
            }
            if trimmed.is_empty() || trimmed.starts_with('#') {
                if trimmed.starts_with('#') {
                    info.comment_lines.push(line_no);
                }
                continue;
            }
            // Measure indentation.
            let mut width = 0usize;
            for ch in line.chars() {
                match ch {
                    ' ' => width += 1,
                    '\t' => {
                        return Err(CompileError::new(
                            Span::new(line_no, width as u32 + 1),
                            "tab character in indentation; indent with four spaces",
                        ))
                    }
                    _ => break,
                }
            }
            let cur = *indents.last().unwrap();
            if width > cur {
                indents.push(width);
                info.indent_widths.push((line_no, width - cur));
                out.push(Token {
                    tok: Tok::Indent,
                    span: Span::new(line_no, 1),
                });
            } else if width < cur {
                if !indents.contains(&width) {
                    return Err(CompileError::new(
                        Span::new(line_no, 1),
                        "this line's indentation does not match any enclosing block",
                    ));
                }
                close_indents(&mut indents, width, line_no, &mut out);
            }
        }

        let chars: Vec<char> = line.chars().collect();
        let mut i = 0usize;
        while i < chars.len() {
            let ch = chars[i];
            let col = i as u32 + 1;
            let span = Span::new(line_no, col);
            match ch {
                ' ' | '\t' => {
                    i += 1;
                }
                '#' => {
                    info.comment_lines.push(line_no);
                    break;
                }
                '(' => {
                    depth += 1;
                    out.push(Token {
                        tok: Tok::LParen,
                        span,
                    });
                    i += 1;
                }
                ')' => {
                    if depth == 0 {
                        return Err(CompileError::new(span, "unmatched `)`"));
                    }
                    depth -= 1;
                    out.push(Token {
                        tok: Tok::RParen,
                        span,
                    });
                    i += 1;
                }
                ',' => {
                    out.push(Token {
                        tok: Tok::Comma,
                        span,
                    });
                    i += 1;
                }
                ':' => {
                    out.push(Token {
                        tok: Tok::Colon,
                        span,
                    });
                    i += 1;
                }
                '.' => {
                    out.push(Token {
                        tok: Tok::Dot,
                        span,
                    });
                    i += 1;
                }
                '=' => {
                    if chars.get(i + 1) == Some(&'=') {
                        return Err(CompileError::new(span, "`==` comparisons are not part of Jeroo; use a sensor such as isFacing(NORTH)"));
                    }
                    out.push(Token {
                        tok: Tok::Assign,
                        span,
                    });
                    i += 1;
                }
                ';' => {
                    return Err(CompileError::new(
                        span,
                        "semicolons are not allowed; put each statement on its own line",
                    ));
                }
                c if c.is_ascii_digit() => {
                    let start = i;
                    while i < chars.len() && chars[i].is_ascii_digit() {
                        i += 1;
                    }
                    let s: String = chars[start..i].iter().collect();
                    let v = s
                        .parse::<i64>()
                        .map_err(|_| CompileError::new(span, "number is too large"))?;
                    out.push(Token {
                        tok: Tok::Int(v),
                        span,
                    });
                }
                c if c.is_ascii_alphabetic() || c == '_' => {
                    let start = i;
                    while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '_') {
                        i += 1;
                    }
                    let s: String = chars[start..i].iter().collect();
                    out.push(Token {
                        tok: Tok::Name(s),
                        span,
                    });
                }
                '-' => {
                    return Err(CompileError::new(
                        span,
                        "negative numbers and subtraction are not part of Jeroo",
                    ));
                }
                other => {
                    return Err(CompileError::new(
                        span,
                        format!("unexpected character {other:?}"),
                    ));
                }
            }
        }
        if depth == 0 {
            out.push(Token {
                tok: Tok::Newline,
                span: Span::new(line_no, chars.len() as u32 + 1),
            });
        }
    }
    if depth > 0 {
        return Err(CompileError::new(
            Span::new(last_line, 1),
            "missing `)` before end of file",
        ));
    }
    close_indents(&mut indents, 0, last_line, &mut out);
    out.push(Token {
        tok: Tok::Eof,
        span: Span::new(last_line, 1),
    });
    Ok((out, info))
}

fn close_indents(indents: &mut Vec<usize>, width: usize, line: u32, out: &mut Vec<Token>) {
    while *indents.last().unwrap() > width {
        indents.pop();
        out.push(Token {
            tok: Tok::Dedent,
            span: Span::new(line, 1),
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kinds(src: &str) -> Vec<Tok> {
        lex(src).unwrap().0.into_iter().map(|t| t.tok).collect()
    }

    #[test]
    fn indent_dedent() {
        let k = kinds("def a(self):\n    self.hop()\n\nx = Jeroo()\n");
        assert!(k.contains(&Tok::Indent));
        assert!(k.contains(&Tok::Dedent));
        assert_eq!(k.last(), Some(&Tok::Eof));
    }

    #[test]
    fn comments_recorded() {
        let (_, info) = lex("# hi\nx = Jeroo() # there\n").unwrap();
        assert_eq!(info.comment_lines, vec![1, 2]);
    }

    #[test]
    fn markers() {
        let k = kinds("@PYTHON\n@@\nx = Jeroo()\n");
        assert_eq!(k[0], Tok::AtPython);
        assert_eq!(k[1], Tok::AtAt);
    }

    #[test]
    fn errors() {
        assert!(lex("\tx = Jeroo()").unwrap_err().message.contains("tab"));
        assert!(lex("x = Jeroo();")
            .unwrap_err()
            .message
            .contains("semicolon"));
        let e = lex("def a(self):\n        self.hop()\n    self.hop()\n").unwrap_err();
        assert_eq!(e.span.line, 3);
    }

    #[test]
    fn paren_joins_lines() {
        let k =
            kinds("while (self.isClear(AHEAD) and\n       self.isClear(LEFT)):\n    self.hop()\n");
        let newlines = k.iter().filter(|t| **t == Tok::Newline).count();
        assert_eq!(newlines, 2);
    }
}
