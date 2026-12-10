//! Compiling and copying the runtime: what is written, when, and what coexists.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

use rayon::prelude::*;
use tempfile::TempDir;

use crate::install::runtime::{compile_beside, copy, is_module_source, remove_compiled_beside};
use crate::install::transpile::transpile;
use crate::support::error::Error;
use crate::support::framework;

type Outcome = Result<(), Box<dyn std::error::Error>>;

/// Enough modules that the threads compile several at once.
const PARALLEL_MODULES: usize = 64;

fn write(folder: &Path, name: &str, text: &str) -> io::Result<()> {
    let file = folder.join(name);
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(file, text)
}

struct Folders {
    _base: TempDir,
    source: PathBuf,
    target: PathBuf,
}

fn folders() -> io::Result<Folders> {
    let base = tempfile::tempdir()?;
    let source = base.path().join("runtime");
    let target = base.path().join("installed");
    fs::create_dir_all(&source)?;
    fs::create_dir_all(&target)?;
    Ok(Folders {
        _base: base,
        source,
        target,
    })
}

fn names(changed: impl IntoIterator<Item = PathBuf>) -> Vec<String> {
    let mut names: Vec<String> = changed
        .into_iter()
        .map(|name| name.to_string_lossy().replace('\\', "/"))
        .collect();
    names.sort();
    names
}

#[test]
fn without_a_ts_module_it_is_the_copy_it_was() -> Outcome {
    let folders = folders()?;
    write(&folders.source, "loader.cjs", "module.exports = 1;\n")?;
    write(&folders.source, "host/a.cjs", "module.exports = 2;\n")?;
    write(&folders.source, "host/a.test.cjs.txt", "ignored\n")?;
    let changed = copy(&folders.source, &folders.target)?;
    assert_eq!(names(changed), ["host/a.cjs", "loader.cjs"]);
    assert_eq!(
        fs::read_to_string(folders.target.join("host/a.cjs"))?,
        "module.exports = 2;\n"
    );
    assert_eq!(
        names(copy(&folders.source, &folders.target)?),
        Vec::<String>::new()
    );
    Ok(())
}

#[test]
fn a_ts_module_is_compiled_beside_a_cjs_one_copied_as_it_is() -> Outcome {
    let folders = folders()?;
    write(&folders.source, "old.cjs", "module.exports = { n: 1 };\n")?;
    write(
        &folders.source,
        "live/new.ts",
        "export const n: number = 2;\n",
    )?;
    write(&folders.source, "live/types.d.ts", "export type T = 1;\n")?;
    write(&folders.source, "live/new.test.ts", "export const t = 1;\n")?;
    let changed = copy(&folders.source, &folders.target)?;
    assert_eq!(names(changed), ["live/new.cjs", "old.cjs"]);
    assert_eq!(
        fs::read(folders.target.join("old.cjs"))?,
        fs::read(folders.source.join("old.cjs"))?
    );
    assert!(!folders.target.join("live/types.cjs").exists());
    assert!(!folders.target.join("live/new.test.cjs").exists());
    Ok(())
}

#[test]
fn a_changed_ts_rewrites_only_its_cjs() -> Outcome {
    let folders = folders()?;
    write(&folders.source, "a.ts", "export const a = 1;\n")?;
    write(&folders.source, "b.ts", "export const b = 1;\n")?;
    write(&folders.source, "c.cjs", "module.exports = 1;\n")?;
    copy(&folders.source, &folders.target)?;
    assert_eq!(
        names(copy(&folders.source, &folders.target)?),
        Vec::<String>::new()
    );
    write(&folders.source, "b.ts", "export const b = 2;\n")?;
    assert_eq!(names(copy(&folders.source, &folders.target)?), ["b.cjs"]);
    // An edit of what the compiled text does not show writes nothing
    write(&folders.source, "b.ts", "export const b = 2; // note\n")?;
    assert_eq!(
        names(copy(&folders.source, &folders.target)?),
        Vec::<String>::new()
    );
    Ok(())
}

#[test]
fn a_module_removed_from_the_sources_is_removed_from_the_copy() -> Outcome {
    let folders = folders()?;
    write(&folders.source, "a.ts", "export const a = 1;\n")?;
    copy(&folders.source, &folders.target)?;
    fs::remove_file(folders.source.join("a.ts"))?;
    assert_eq!(names(copy(&folders.source, &folders.target)?), ["a.cjs"]);
    assert!(!folders.target.join("a.cjs").exists());
    Ok(())
}

#[test]
fn a_ts_and_a_cjs_of_one_stem_are_an_error() -> Outcome {
    let folders = folders()?;
    write(&folders.source, "a.ts", "export const a = 1;\n")?;
    write(&folders.source, "a.cjs", "module.exports = 1;\n")?;
    let Err(error) = copy(&folders.source, &folders.target) else {
        return Err("they coexisted".into());
    };
    assert!(matches!(error, Error::Colliding { .. }));
    assert!(error.to_string().contains("would both be the module"));
    assert_eq!(fs::read_dir(&folders.target)?.count(), 0);
    Ok(())
}

#[test]
fn a_module_that_does_not_compile_writes_nothing_and_every_problem_is_said() -> Outcome {
    let folders = folders()?;
    write(&folders.source, "good.ts", "export const a = 1;\n")?;
    write(&folders.source, "bad/one.ts", "const x = await 1;\n")?;
    write(
        &folders.source,
        "bad/two.ts",
        "\n\nexport const y = import.meta.url;\n",
    )?;
    let Err(error) = copy(&folders.source, &folders.target) else {
        return Err("it compiled".into());
    };
    let text = error.to_string();
    let lines: Vec<&str> = text.lines().collect();
    assert_eq!(lines.len(), 2, "{text}");
    assert!(lines
        .first()
        .is_some_and(|line| line.contains("one.ts:1:11:")));
    assert!(lines.get(1).is_some_and(|line| line.contains("two.ts:3:")));
    assert_eq!(fs::read_dir(&folders.target)?.count(), 0);
    Ok(())
}

#[test]
fn compiling_in_parallel_is_compiling_in_turn() -> Outcome {
    let sources: Vec<String> = (0..PARALLEL_MODULES)
        .map(|index| {
            format!(
                "import {{ v{index} }} from \"./m{index}.ts\";\nexport default function f{index}(): number {{ return v{index}; }}\nexport const k{index}: number = {index};\n"
            )
        })
        .collect();
    let serial: Vec<String> = sources
        .iter()
        .map(|text| transpile(text, Path::new("m.ts")).map_err(|found| found.to_string()))
        .collect::<Result<_, _>>()?;
    let parallel: Vec<String> = sources
        .par_iter()
        .map(|text| transpile(text, Path::new("m.ts")).map_err(|found| found.to_string()))
        .collect::<Result<_, _>>()?;
    assert_eq!(serial, parallel);
    Ok(())
}

#[test]
fn only_module_sources_are_modules() {
    assert!(is_module_source(Path::new("a/b.ts")));
    assert!(!is_module_source(Path::new("a/b.d.ts")));
    assert!(!is_module_source(Path::new("a/b.test.ts")));
    assert!(!is_module_source(Path::new("a/b.cjs")));
}

/// A module written as `TypeScript` is compiled into the installed folder and required by a
/// `.cjs` module under node, whose answer shows the imports, the exports and the interop.
#[test]
fn a_compiled_module_is_required_by_a_cjs_one_under_node() -> Outcome {
    let folders = folders()?;
    write(
        &folders.source,
        "util/math.ts",
        "export const double = (n: number): number => n * 2;\nexport default function name(): string { return \"math\"; }\nexport interface Unused { a: 1 }\n",
    )?;
    write(
        &folders.source,
        "util/index.ts",
        "import label, { double } from \"./math.ts\";\nimport legacy from \"../legacy.cjs\";\nexport * from \"./math.ts\";\nexport const answer: number = double(21);\nexport const text = `${label()}-${legacy.id}`;\nexport const lazy = async (): Promise<number> => (await import(\"./math.ts\")).double(4);\n",
    )?;
    write(
        &folders.source,
        "legacy.cjs",
        "module.exports = { id: 7 };\n",
    )?;
    write(
        &folders.source,
        "main.cjs",
        "const index = require(\"./util/index.cjs\");\nindex.lazy().then((lazy) => console.log(JSON.stringify([index.answer, index.text, index.double(1), lazy, Object.keys(index).sort()])));\n",
    )?;
    copy(&folders.source, &folders.target)?;
    let output =
        Command::new(std::env::var_os(framework::NODE_ENV).unwrap_or_else(|| "node".into()))
            .arg(folders.target.join("main.cjs"))
            .output()?;
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(
        String::from_utf8(output.stdout)?.trim(),
        "[42,\"math-7\",2,8,[\"answer\",\"double\",\"lazy\",\"text\"]]"
    );
    Ok(())
}

#[test]
fn the_compiled_files_beside_the_sources_are_marked_and_the_install_ignores_them() -> Outcome {
    let folders = folders()?;
    write(
        &folders.source,
        "a/x.ts",
        "export const x = 1;
",
    )?;
    write(
        &folders.source,
        "hand.cjs",
        "module.exports = 1;
",
    )?;
    assert_eq!(names(compile_beside(&folders.source)?), ["a/x.cjs"]);
    let beside = fs::read_to_string(folders.source.join("a/x.cjs"))?;
    assert!(beside.starts_with(
        "// @generated by vscode-dev from a/x.ts; do not edit
\"use strict\";"
    ));
    assert_eq!(
        names(compile_beside(&folders.source)?),
        Vec::<String>::new()
    );
    // The `.ts` is what is installed, not the file beside it
    assert_eq!(
        names(copy(&folders.source, &folders.target)?),
        ["a/x.cjs", "hand.cjs"]
    );
    assert!(!fs::read_to_string(folders.target.join("a/x.cjs"))?.contains("@generated"));
    assert_eq!(names(remove_compiled_beside(&folders.source)?), ["a/x.cjs"]);
    assert!(folders.source.join("hand.cjs").exists());
    assert!(!folders.source.join("a/x.cjs").exists());
    Ok(())
}
