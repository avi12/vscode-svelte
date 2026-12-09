//! The contribution points the install and the manifest check name.

/// The contributions of theme files, which VS Code can watch.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ThemeContribution {
    Themes,
    IconThemes,
    ProductIconThemes,
}

impl ThemeContribution {
    pub(crate) const ALL: [Self; 3] = [Self::Themes, Self::IconThemes, Self::ProductIconThemes];

    /// The key in `contributes`.
    pub(crate) const fn key(self) -> &'static str {
        match self {
            Self::Themes => "themes",
            Self::IconThemes => "iconThemes",
            Self::ProductIconThemes => "productIconThemes",
        }
    }

    /// The one `key` names, if it is a theme contribution.
    pub(crate) fn named(key: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.key() == key)
    }
}

/// The contributions the companions treat in a way of their own.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ContributionKind {
    ViewsContainers,
    Views,
    Commands,
    Menus,
    Submenus,
    Colors,
    CustomEditors,
    Notebooks,
    TypeScriptServerPlugins,
    Walkthroughs,
    Configuration,
    Theme(ThemeContribution),
}

impl ContributionKind {
    const PLAIN: [Self; 11] = [
        Self::ViewsContainers,
        Self::Views,
        Self::Commands,
        Self::Menus,
        Self::Submenus,
        Self::Colors,
        Self::CustomEditors,
        Self::Notebooks,
        Self::TypeScriptServerPlugins,
        Self::Walkthroughs,
        Self::Configuration,
    ];

    /// The key in `contributes`.
    pub(crate) const fn key(self) -> &'static str {
        match self {
            Self::ViewsContainers => "viewsContainers",
            Self::Views => "views",
            Self::Commands => "commands",
            Self::Menus => "menus",
            Self::Submenus => "submenus",
            Self::Colors => "colors",
            Self::CustomEditors => "customEditors",
            Self::Notebooks => "notebooks",
            Self::TypeScriptServerPlugins => "typescriptServerPlugins",
            Self::Walkthroughs => "walkthroughs",
            Self::Configuration => "configuration",
            Self::Theme(theme) => theme.key(),
        }
    }

    /// The one `key` names.
    pub(crate) fn named(key: &str) -> Option<Self> {
        Self::PLAIN
            .into_iter()
            .find(|kind| kind.key() == key)
            .or_else(|| ThemeContribution::named(key).map(Self::Theme))
    }

    /// Whether each entry is a part of its own, since swapping one disturbs what shows it.
    pub(crate) const fn is_split_by_entry(self) -> bool {
        matches!(self, Self::Theme(_) | Self::CustomEditors | Self::Notebooks)
    }
}
