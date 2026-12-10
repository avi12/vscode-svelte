//! Counts the lines that are neither blank nor only a comment.

use crate::file_size::paths::Language;

const CFG_TEST_ATTRIBUTE: &str = "#[cfg(test)]";
const LINE_COMMENT: &str = "//";
/// The openers and closers of block comments.
const BLOCK_COMMENTS: [(&str, &str); 2] = [("/*", "*/"), ("<!--", "-->")];

/// Where the scan of a Rust file stands.
#[derive(Debug, Clone, Copy)]
enum Item {
    Kept,
    /// An item under `#[cfg(test)]` whose body has not opened.
    Head {
        depth: isize,
    },
    /// Inside the braces of such an item.
    Body {
        depth: isize,
    },
}

fn brace_balance(line: &str) -> isize {
    line.chars()
        .map(|character| match character {
            '{' => 1,
            '}' => -1,
            _ => 0,
        })
        .sum()
}

/// The lines of a Rust file without the items under `#[cfg(test)]`.
fn without_test_items<'text>(
    lines: impl Iterator<Item = &'text str>,
) -> impl Iterator<Item = &'text str> {
    lines
        .scan(Item::Kept, |item, line| {
            let (before, was_inside) = match *item {
                Item::Kept => {
                    let is_attribute = line.trim() == CFG_TEST_ATTRIBUTE;
                    if is_attribute {
                        *item = Item::Head { depth: 0 };
                    }
                    return Some((!is_attribute).then_some(line));
                }
                Item::Head { depth } => (depth, false),
                Item::Body { depth } => (depth, true),
            };
            let depth = before + brace_balance(line);
            let is_inside = was_inside || line.contains('{');
            let is_end = if is_inside {
                depth <= 0
            } else {
                line.trim_end().ends_with(';')
            };
            *item = match (is_end, is_inside) {
                (true, _) => Item::Kept,
                (false, true) => Item::Body { depth },
                (false, false) => Item::Head { depth },
            };
            Some(None)
        })
        .flatten()
}

fn count<'text>(lines: impl Iterator<Item = &'text str>, is_css: bool) -> usize {
    let mut pending_closer: Option<&str> = None;
    lines
        .map(str::trim)
        .filter(|line| {
            if let Some(closer) = pending_closer {
                pending_closer = (!line.contains(closer)).then_some(closer);
                return false;
            }
            let comment = BLOCK_COMMENTS
                .iter()
                .find(|(open, _)| line.starts_with(open));
            if let Some(&(open, close)) = comment {
                let is_closed = line.ends_with(close) && line.len() >= open.len() + close.len();
                pending_closer = (!is_closed).then_some(close);
                return false;
            }
            !line.is_empty() && (is_css || !line.starts_with(LINE_COMMENT))
        })
        .count()
}

/// The code lines of the file at `path`.
pub(super) fn code_lines(path: &str, text: &str) -> usize {
    match Language::for_path(path) {
        Some(Language::Rust) => count(without_test_items(text.lines()), false),
        Some(Language::Css) => count(text.lines(), true),
        _ => count(text.lines(), false),
    }
}

#[cfg(test)]
mod tests {
    use crate::file_size::count::code_lines;

    #[test]
    fn skips_blank_lines_and_comment_only_lines() {
        let text =
            "// note\n\nconst a = 1;\n/* block\nstill comment */\nconst b = 2; // end\n/** doc */";
        assert_eq!(code_lines("a.ts", text), 2);
    }

    #[test]
    fn drops_test_modules_and_declarations_from_rust() {
        let text = "fn a() {}\r\n#[cfg(test)]\r\nmod tests {\r\n    fn t() {\r\n    }\r\n}\r\n#[cfg(test)]\r\nmod more_tests;\r\nfn b() {}";
        assert_eq!(code_lines("a.rs", text), 2);
    }

    #[test]
    fn counts_a_svelte_files_script_template_and_style_without_html_comments() {
        let text = "<script>\n</script>\n<!-- note -->\n<p>a</p>\n<style>\n</style>";
        assert_eq!(code_lines("A.svelte", text), 5);
    }
}
