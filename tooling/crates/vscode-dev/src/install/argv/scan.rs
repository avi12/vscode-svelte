//! Reads the text of `argv.json` far enough to say where a new id goes.

use std::iter::Peekable;
use std::str::CharIndices;

use crate::install::argv::LIST_KEY;

const BYTE_ORDER_MARK: char = '\u{feff}';
/// How many brackets are open directly in the file's object, and in a list in it.
const OBJECT_DEPTH: usize = 1;
const LIST_DEPTH: usize = 2;
const NOT_AN_OBJECT: &str = "the file is no object";
const NOT_A_LIST: &str = "enable-proposed-api is not a list";
const CLOSES_NOTHING: &str = "a bracket closes nothing";

/// What a character that is no whitespace means.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Token {
    OpenObject,
    CloseObject,
    OpenList,
    CloseList,
    Comma,
    Colon,
    Quote,
    Slash,
    Other,
}

impl From<char> for Token {
    fn from(found: char) -> Self {
        match found {
            '{' => Self::OpenObject,
            '}' => Self::CloseObject,
            '[' => Self::OpenList,
            ']' => Self::CloseList,
            ',' => Self::Comma,
            ':' => Self::Colon,
            '"' => Self::Quote,
            '/' => Self::Slash,
            _ => Self::Other,
        }
    }
}

/// The last token that is no whitespace or comment: where it ends, and what it is.
#[derive(Debug, Clone, Copy)]
pub(super) struct Last {
    pub(super) end: usize,
    pub(super) token: Token,
}

#[derive(Debug)]
pub(super) struct List {
    is_open: bool,
    /// Where the closing bracket is.
    pub(super) close: usize,
    /// The token before the closing bracket.
    pub(super) last: Last,
    pub(super) ids: Vec<String>,
}

#[derive(Debug)]
pub(super) struct Layout {
    /// The token before the object's closing bracket.
    pub(super) last: Last,
    pub(super) list: Option<List>,
}

struct Scanner<'text> {
    text: &'text str,
    chars: Peekable<CharIndices<'text>>,
    depth: usize,
    last: Option<Last>,
    /// The key, offset the top of the object, whose value is being read.
    key: Option<String>,
    /// Whether the next value is the list's, which must be an array.
    is_awaiting_list: bool,
    list: Option<List>,
}

type Scanned<Value> = Result<Value, &'static str>;

impl<'text> Scanner<'text> {
    fn new(text: &'text str) -> Self {
        Self {
            text,
            chars: text.char_indices().peekable(),
            depth: 0,
            last: None,
            key: None,
            is_awaiting_list: false,
            list: None,
        }
    }

    fn is_after(&self, tokens: &[Token]) -> bool {
        self.last.is_some_and(|last| tokens.contains(&last.token))
    }

    fn mark(&mut self, end: usize, token: Token) {
        self.last = Some(Last { end, token });
    }

    /// Notes that a value starts, which the list's key needs to be an array.
    fn value(&mut self) -> Scanned<()> {
        if self.is_awaiting_list {
            return Err(NOT_A_LIST);
        }
        Ok(())
    }

    fn comment(&mut self) -> Scanned<()> {
        match self.chars.next() {
            Some((_, '/')) => {
                for (_, next) in self.chars.by_ref() {
                    let is_line_end = next == '\n';
                    if is_line_end {
                        break;
                    }
                }
                Ok(())
            }
            Some((_, '*')) => {
                let mut before = ' ';
                for (_, next) in self.chars.by_ref() {
                    let is_closing = before == '*' && next == '/';
                    if is_closing {
                        return Ok(());
                    }
                    before = next;
                }
                Err("a comment is never closed")
            }
            _ => Err("a stray slash"),
        }
    }

    fn string(&mut self, start: usize) -> Scanned<()> {
        let mut is_escaped = false;
        let mut end = None;
        for (offset, next) in self.chars.by_ref() {
            match next {
                _ if is_escaped => is_escaped = false,
                '\\' => is_escaped = true,
                '"' => {
                    end = Some(offset);
                    break;
                }
                _ => {}
            }
        }
        let end = end.ok_or("a string is never closed")?;
        let content = self
            .text
            .get(start + 1..end)
            .ok_or("a string is cut in the middle of a character")?
            .to_owned();
        self.value_or_name(content)?;
        self.mark(end + 1, Token::Quote);
        Ok(())
    }

    /// A string is a key at the top of the object and an id in the list, and a value elsewhere.
    fn value_or_name(&mut self, content: String) -> Scanned<()> {
        let is_key =
            self.depth == OBJECT_DEPTH && self.is_after(&[Token::OpenObject, Token::Comma]);
        if is_key {
            self.key = Some(content);
            return Ok(());
        }
        self.value()?;
        let is_id = self.depth == LIST_DEPTH && self.is_after(&[Token::OpenList, Token::Comma]);
        if let Some(list) = self.list.as_mut().filter(|list| list.is_open && is_id) {
            list.ids.push(content);
        }
        Ok(())
    }

    fn colon(&mut self, offset: usize) {
        let is_in_object = self.depth == OBJECT_DEPTH;
        if is_in_object {
            self.is_awaiting_list = self.key.as_deref() == Some(LIST_KEY);
        }
        self.mark(offset + 1, Token::Colon);
    }

    fn open(&mut self, offset: usize, token: Token) -> Scanned<()> {
        let is_outside_object = self.depth == 0 && token != Token::OpenObject;
        if is_outside_object {
            return Err(NOT_AN_OBJECT);
        }
        if self.is_awaiting_list {
            let is_list = token == Token::OpenList;
            if !is_list {
                return Err(NOT_A_LIST);
            }
            self.is_awaiting_list = false;
            self.list = Some(List {
                is_open: true,
                close: offset,
                last: Last {
                    end: offset + 1,
                    token,
                },
                ids: Vec::new(),
            });
        }
        self.depth += 1;
        self.mark(offset + 1, token);
        Ok(())
    }

    /// The layout, once the object closes.
    fn close(&mut self, offset: usize, token: Token) -> Scanned<Option<Layout>> {
        let before = self.last.ok_or(CLOSES_NOTHING)?;
        self.depth = self.depth.checked_sub(1).ok_or(CLOSES_NOTHING)?;
        let is_list_end = self.depth == OBJECT_DEPTH && token == Token::CloseList;
        if let Some(list) = self
            .list
            .as_mut()
            .filter(|list| list.is_open && is_list_end)
        {
            list.is_open = false;
            list.close = offset;
            list.last = before;
        }
        let is_nested = self.depth > 0;
        if is_nested {
            self.mark(offset + 1, token);
            return Ok(None);
        }
        let is_object_end = token == Token::CloseObject;
        if !is_object_end {
            return Err(NOT_AN_OBJECT);
        }
        Ok(Some(Layout {
            last: before,
            list: self.list.take(),
        }))
    }

    fn other(&mut self, offset: usize, found: char) -> Scanned<()> {
        let token = Token::from(found);
        match token {
            Token::Comma if self.depth == OBJECT_DEPTH => self.key = None,
            Token::Comma => {}
            _ => self.value()?,
        }
        self.mark(offset + found.len_utf8(), token);
        Ok(())
    }
}

pub(super) fn scan(text: &str) -> Scanned<Layout> {
    let mut scanner = Scanner::new(text);
    while let Some((offset, next)) = scanner.chars.next() {
        let token = Token::from(next);
        match token {
            Token::Slash => scanner.comment()?,
            Token::Quote => scanner.string(offset)?,
            Token::OpenObject | Token::OpenList => scanner.open(offset, token)?,
            Token::CloseObject | Token::CloseList => {
                if let Some(layout) = scanner.close(offset, token)? {
                    return Ok(layout);
                }
            }
            Token::Colon => scanner.colon(offset),
            _ if next.is_whitespace() || next == BYTE_ORDER_MARK => {}
            Token::Comma | Token::Other => scanner.other(offset, next)?,
        }
    }
    Err("the object is never closed")
}
