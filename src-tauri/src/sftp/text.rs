//! Boundary for an LF-only editor model. Reject mixed or legacy endings to
//! prevent an implicit whole-file rewrite. Never consult the local OS.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Endings {
    Lf,
    Crlf,
}

#[derive(Debug, PartialEq, Eq)]
pub enum TextError {
    MixedOrLegacyEndings,
    NotNormalized,
}

impl Endings {
    pub fn decode(content: &str) -> Result<(Self, String), TextError> {
        if !content.contains('\r') {
            return Ok((Self::Lf, content.to_owned()));
        }
        let normalized = content.replace("\r\n", "\n");
        if normalized.contains('\r')
            || normalized.matches('\n').count() != content.matches('\r').count()
        {
            return Err(TextError::MixedOrLegacyEndings);
        }
        Ok((Self::Crlf, normalized))
    }
    pub fn encode(self, editor: &str) -> Result<String, TextError> {
        if editor.contains('\r') {
            return Err(TextError::NotNormalized);
        }
        Ok(match self {
            Self::Lf => editor.to_owned(),
            Self::Crlf => editor.replace('\n', "\r\n"),
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn round_trip_preserves_line_endings_and_final_newline() {
        for text in [
            "",
            "单行",
            "a\n\nb",
            "a\n\n",
            "\u{feff}中文\r\nabc",
            "x\r\n\r\n",
        ] {
            let (eol, editor) = Endings::decode(text).unwrap();
            assert!(!editor.contains('\r'));
            assert_eq!(eol.encode(&editor).unwrap(), text);
        }
        assert_eq!(Endings::Crlf.encode("a\nb").unwrap(), "a\r\nb");
    }
    #[test]
    fn never_silently_normalize_mixed_lines() {
        for text in ["a\rb", "x\r\ny\n", "\r\r\n"] {
            assert_eq!(Endings::decode(text), Err(TextError::MixedOrLegacyEndings));
        }
        assert_eq!(Endings::Crlf.encode("\r\n"), Err(TextError::NotNormalized));
    }
}
