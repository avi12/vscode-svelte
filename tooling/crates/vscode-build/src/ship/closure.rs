//! Lays out dependencies and everything they depend on as a `node_modules` folder Node resolves
//! them in.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use vscode_sources::NODE_MODULES;

use crate::error::{Error, Result};
use crate::ship::packages::{self, Package};
use crate::ship::Dependency;

/// A package to copy.
#[derive(Debug)]
pub(super) struct Placement {
    /// Its installed folder.
    pub(super) source: PathBuf,
    /// Where it goes, absolute.
    pub(super) target: PathBuf,
    /// Whether it declares the platforms it runs on.
    pub(super) is_for_one_platform: bool,
}

/// The packages placed so far.
#[derive(Default)]
struct Layout {
    /// By target, the folder each is a copy of.
    placed: HashMap<PathBuf, PathBuf>,
    /// In the order they were placed.
    placements: Vec<Placement>,
    /// The manifests of those, until their dependencies are placed.
    packages: Vec<Package>,
}

impl Layout {
    fn place(&mut self, source: PathBuf, target: PathBuf) -> Result<()> {
        let package = Package::read(&source)?;
        self.placed.insert(target.clone(), source.clone());
        self.placements.push(Placement {
            source,
            target,
            is_for_one_platform: package.is_for_one_platform(),
        });
        self.packages.push(package);
        Ok(())
    }

    /// The copy of `name` that Node finds from the package at `target`, searching up to `top`.
    fn visible(&self, name: &str, target: &Path, top: &Path) -> Option<&PathBuf> {
        target
            .ancestors()
            .take_while(|folder| *folder != top)
            .filter(|folder| folder.file_name().is_none_or(|last| last != NODE_MODULES))
            .map(|folder| folder.join(NODE_MODULES))
            .chain([top.to_path_buf()])
            .find_map(|searched| self.placed.get(&packages::within(&searched, name)))
    }

    /// Places what the package at `index` needs and does not find already.
    fn place_needed(&mut self, index: usize, modules: &Path) -> Result<()> {
        let (Some(placement), Some(package)) =
            (self.placements.get(index), self.packages.get(index))
        else {
            return Ok(());
        };
        let target = placement.target.clone();
        let mut needed = Vec::new();
        for name in package.needed() {
            match packages::find(name, &placement.source) {
                Some(folder) => needed.push((name.to_owned(), folder)),
                None if package.requires(name) => {
                    return Err(Error::Missing {
                        name: name.to_owned(),
                        folder: placement.source.clone(),
                    })
                }
                None => {}
            }
        }
        for (name, folder) in needed {
            let visible = self.visible(&name, &target, modules);
            let is_found_already = visible == Some(&folder);
            if is_found_already {
                continue;
            }
            let top = if visible.is_none() {
                modules.to_path_buf()
            } else {
                target.join(NODE_MODULES)
            };
            self.place(folder, packages::within(&top, &name))?;
        }
        Ok(())
    }
}

/// Where each package goes under `modules`: at its top, or inside the package that depends on it
/// when another version of it already has the name there.
pub(super) fn lay_out(direct: &[&Dependency], modules: &Path) -> Result<Vec<Placement>> {
    let mut layout = Layout::default();
    for Dependency { name, folder } in direct.iter().copied() {
        let target = packages::within(modules, name);
        match layout.placed.get(&target) {
            None => layout.place(folder.clone(), target)?,
            Some(taken) if taken == folder => {}
            Some(taken) => {
                return Err(Error::TwoCopies {
                    name: name.clone(),
                    first: taken.clone(),
                    second: folder.clone(),
                })
            }
        }
    }

    // The list grows while it is walked, so a package's dependencies are placed before theirs are
    let mut next = 0;
    loop {
        let is_walked = next >= layout.placements.len();
        if is_walked {
            break;
        }
        layout.place_needed(next, modules)?;
        next += 1;
    }
    Ok(layout.placements)
}
