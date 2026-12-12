//! The service the dev bridge asks to rewrite host modules: a request per line on the input, an
//! answer per line on the output, in the order asked.

use std::io::{BufRead, Write};

use serde::{Deserialize, Serialize};

use crate::scopes::{keep_scope_over_awaits, Hooks};

/// One module to rewrite.
#[derive(Debug, Deserialize)]
struct Request {
    id: u64,
    code: String,
    /// The function the rewritten code calls at a suspension.
    pause: String,
    /// The function it calls to resume.
    resume: String,
}

/// What a request gets back: the rewritten code, or why there is none.
#[derive(Debug, Serialize)]
struct Answer {
    id: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn answer(line: &str) -> Answer {
    let request = match serde_json::from_str::<Request>(line) {
        Ok(request) => request,
        Err(error) => {
            return Answer {
                id: 0,
                code: None,
                error: Some(format!("unreadable request: {error}")),
            }
        }
    };
    let hooks = Hooks {
        pause: &request.pause,
        resume: &request.resume,
    };
    match keep_scope_over_awaits(&request.code, hooks) {
        Ok(code) => Answer {
            id: request.id,
            code: Some(code),
            error: None,
        },
        Err(error) => Answer {
            id: request.id,
            code: None,
            error: Some(error.to_string()),
        },
    }
}

/// Answers every line of `input` on `output` until the input ends.
pub(crate) fn serve(input: impl BufRead, mut output: impl Write) -> std::io::Result<()> {
    for line in input.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }

        let json = serde_json::to_string(&answer(&line)).map_err(std::io::Error::other)?;
        writeln!(output, "{json}")?;
        output.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(input: &str) -> Vec<serde_json::Value> {
        let mut output = Vec::new();
        serve(input.as_bytes(), &mut output).expect("serves");
        String::from_utf8(output)
            .expect("utf8")
            .lines()
            .map(|line| serde_json::from_str(line).expect("json"))
            .collect()
    }

    #[test]
    fn answers_each_line_in_order() {
        let answers = run(concat!(
            r#"{"id":1,"code":"await x;","pause":"p","resume":"r"}"#,
            "

",
            r#"{"id":2,"code":"const = ;","pause":"p","resume":"r"}"#,
            "
",
        ));
        assert_eq!(answers.len(), 2);
        assert_eq!(answers[0]["id"], 1);
        assert_eq!(answers[0]["code"], "r(p(),await x);");
        assert_eq!(answers[1]["id"], 2);
        assert!(answers[1]["error"].is_string());
    }

    #[test]
    fn answers_an_unreadable_line_with_an_error() {
        let answers = run("not json
");
        assert!(answers[0]["error"]
            .as_str()
            .is_some_and(|text| text.starts_with("unreadable")));
    }
}
