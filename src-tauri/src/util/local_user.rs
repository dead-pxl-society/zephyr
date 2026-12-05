use std::sync::{Arc, RwLock};

use crate::db::model::user::User;

/// The current local user, shared by the protocols so a rename takes effect
/// without a restart.
#[derive(Clone, Debug)]
pub struct LocalUser(Arc<RwLock<User>>);

impl LocalUser {
    pub fn new(user: User) -> Self {
        Self(Arc::new(RwLock::new(user)))
    }

    pub fn get(&self) -> User {
        self.0.read().unwrap().clone()
    }

    pub fn name(&self) -> String {
        self.0.read().unwrap().name.clone()
    }

    /// Returns whether the name changed.
    pub fn set(&self, user: User) -> bool {
        let mut current = self.0.write().unwrap();
        let renamed = current.name != user.name;
        *current = user;
        renamed
    }
}
