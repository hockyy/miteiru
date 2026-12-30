//! Files used by the infographic commands. Paths from the renderer are input only.
use super::SourceResult;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};

pub(super) const IMPORTS: &str = "infographic-imports";
pub(super) const IMAGES: &str = "infographic-images";
pub(super) const EXPORTS: &str = "Exports";
const INVALID_PATH: &str = "Choose an absolute local path to a PNG, JPEG or WebP file.";
const UNSAFE_PATH: &str = "The image must be a regular local file without links.";
const READ_ERROR: &str = "Could not read the infographic image.";
const DIR_ERROR: &str = "Could not access the local infographic folder.";
const SAVE_ERROR: &str = "Could not save the infographic file.";

#[cfg(windows)]
use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
#[cfg(windows)]
use windows_sys::Win32::Storage::FileSystem::{
  GetDriveTypeW, GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, FILE_ATTRIBUTE_HIDDEN,
  FILE_ATTRIBUTE_REPARSE_POINT, FILE_ATTRIBUTE_SYSTEM, FILE_FLAG_BACKUP_SEMANTICS,
  FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE,
};

#[cfg(windows)]
fn normal_name(name: &str) -> bool {
  // Win32 ignores some suffixes and treats reserved device names specially even with extensions.
  let stem = name.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
  !name.ends_with(['.', ' '])
    && !name.contains([':', '*', '?', '"', '<', '>', '|'])
    && !matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$" | "CLOCK$")
    && !stem.strip_prefix("COM").or_else(|| stem.strip_prefix("LPT")).is_some_and(|n| {
      n.chars().count() == 1 && n.contains(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '¹', '²', '³'])
    })
}

fn validate_absolute(path: &Path) -> SourceResult<()> {
  if !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
    return Err(INVALID_PATH.into());
  }
  #[cfg(windows)]
  {
    use std::path::Prefix;
    if !matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_)))
      || path.components().any(|c| matches!(c, Component::Normal(n) if !n.to_str().is_some_and(normal_name)))
    {
      return Err(INVALID_PATH.into());
    }
  }
  Ok(())
}

/// Syntactic checks only. Do not probe an unapproved path, even to check whether it exists.
pub(super) fn staged(profile: &Path, path: &Path) -> SourceResult<bool> {
  validate_absolute(path)?;
  let ext = path.extension().and_then(|n| n.to_str()).unwrap_or("").to_ascii_lowercase();
  if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp")
    || path.file_name().is_none_or(|s| s.to_string_lossy().starts_with('.'))
  {
    return Err(INVALID_PATH.into());
  }
  if path.parent().is_some_and(|p| p == profile.join(IMPORTS)) {
    return Ok(true);
  }
  if path.starts_with(profile)
    || path.components().any(|c| {
      matches!(c, Component::Normal(n) if matches!(
          n.to_string_lossy().to_ascii_lowercase().as_str(),
          ".ssh" | ".gnupg" | ".aws" | ".azure" | ".config" | ".git" | "credentials"
              | "windows" | "system volume information" | "$recycle.bin" | "programdata"
              | "proc" | "sys" | "dev" | "etc"
      ))
    })
  {
    return Err(UNSAFE_PATH.into());
  }
  Ok(false)
}

#[cfg(windows)]
fn file_info(file: &File) -> SourceResult<BY_HANDLE_FILE_INFORMATION> {
  let mut info = BY_HANDLE_FILE_INFORMATION::default();
  // SAFETY: the borrowed file owns the handle, and info is valid writable storage for this call.
  if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0
    || info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0
  {
    return Err(UNSAFE_PATH.into());
  }
  Ok(info)
}

/// Keep directory handles without delete sharing until the final file is open or published.
/// Opening one component at a time with OPEN_REPARSE_POINT also rejects Windows junctions.
fn directories(path: &Path, create: bool) -> SourceResult<Vec<File>> {
  validate_absolute(path)?;
  #[cfg(windows)]
  {
    use windows_sys::Win32::System::WindowsProgramming::{DRIVE_FIXED, DRIVE_REMOVABLE};
    let drive = [path.as_os_str().as_encoded_bytes()[0] as u16, b':' as u16, b'\\' as u16, 0];
    // SAFETY: validate_absolute accepted a drive letter, and drive is a NUL-terminated root.
    if !matches!(unsafe { GetDriveTypeW(drive.as_ptr()) }, DRIVE_FIXED | DRIVE_REMOVABLE) {
      return Err(UNSAFE_PATH.into());
    }
  }
  let mut handles = Vec::new();
  let mut current = PathBuf::new();
  for part in path.components() {
    current.push(part);
    if !matches!(part, Component::Normal(_)) {
      continue;
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    options
      .access_mode(FILE_READ_ATTRIBUTES)
      .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
      .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS);
    #[cfg(unix)]
    {
      use std::os::unix::fs::OpenOptionsExt;
      options.custom_flags(libc::O_NOFOLLOW | libc::O_DIRECTORY);
    }
    let dir = match options.open(&current) {
      Err(e) if create && e.kind() == io::ErrorKind::NotFound => {
        #[cfg(unix)]
        let created = {
          use std::os::unix::fs::DirBuilderExt;
          fs::DirBuilder::new().mode(0o700).create(&current)
        };
        #[cfg(not(unix))]
        let created = fs::create_dir(&current);
        if let Err(e) = created {
          if e.kind() != io::ErrorKind::AlreadyExists {
            return Err(DIR_ERROR.into());
          }
        }
        options.open(&current)
      }
      result => result,
    }
    .map_err(|_| DIR_ERROR)?;
    #[cfg(windows)]
    file_info(&dir)?;
    if !dir.metadata().is_ok_and(|m| m.is_dir()) {
      return Err(UNSAFE_PATH.into());
    }
    handles.push(dir);
  }
  Ok(handles)
}

pub(super) fn imports(profile: &Path) -> SourceResult<PathBuf> {
  let path = profile.join(IMPORTS);
  directories(&path, true)?;
  Ok(path)
}

pub(super) fn read(path: &Path, limit: usize) -> SourceResult<Vec<u8>> {
  let _parents = directories(path.parent().ok_or(INVALID_PATH)?, false)?;
  let mut options = OpenOptions::new();
  options.read(true);
  #[cfg(windows)]
  options.share_mode(FILE_SHARE_READ).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
  #[cfg(unix)]
  {
    use std::os::unix::fs::OpenOptionsExt;
    options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
  }
  let file = options.open(path).map_err(|_| READ_ERROR)?;
  let meta = file.metadata().map_err(|_| READ_ERROR)?;
  if !meta.is_file() {
    return Err(UNSAFE_PATH.into());
  }
  #[cfg(windows)]
  {
    let info = file_info(&file)?;
    if info.nNumberOfLinks != 1
      || info.dwFileAttributes & (FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM) != 0
    {
      return Err(UNSAFE_PATH.into());
    }
  }
  #[cfg(unix)]
  {
    use std::os::unix::fs::MetadataExt;
    if meta.nlink() != 1 {
      return Err(UNSAFE_PATH.into());
    }
  }
  if meta.len() > limit as u64 {
    return Err(super::TOO_LARGE.into());
  }
  let mut bytes = Vec::with_capacity(meta.len() as usize);
  file.take(limit as u64 + 1).read_to_end(&mut bytes).map_err(|_| READ_ERROR)?;
  if bytes.len() > limit {
    return Err(super::TOO_LARGE.into());
  }
  Ok(bytes)
}

/// Only internal filenames reach this function. A failed or interrupted encode cannot replace
/// an earlier export or leave a partial file with the final extension.
pub(super) fn save(path: &Path, bytes: &[u8]) -> SourceResult<()> {
  let dir = path.parent().ok_or(DIR_ERROR)?;
  let _parents = directories(dir, true)?;
  let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(|_| SAVE_ERROR)?;
  temp.write_all(bytes).map_err(|_| SAVE_ERROR)?;
  temp.persist_noclobber(path).map_err(|_| SAVE_ERROR)?;
  Ok(())
}
