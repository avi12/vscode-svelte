//! How the extension is added to, kept in and removed from the list of installed extensions VS
//! Code reads: a rename hands over to a successor, and a change of activation events lists it again.

pub(super) mod listed;
pub(super) mod relist;
pub(super) mod rename;
