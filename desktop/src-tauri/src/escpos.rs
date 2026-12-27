//! Traduce a ESC/POS, el lenguaje de las impresoras térmicas, un ticket ya armado por
//! la app. Aquí no se decide qué dice el ticket: solo se comprueba que quepa y que cada
//! letra exista en la impresora.

use serde::Deserialize;

/// Lo de fábrica, para que no afecte lo que dejó puesto el trabajo anterior.
const INITIALIZE: &[u8] = b"\x1b@";
/// Muchas impresoras arrancan en modo chino y ahí los acentos salen como otra letra.
const LEAVE_CHINESE_MODE: &[u8] = b"\x1c.";
/// La página de códigos 850: español completo, y la traen casi todas.
const USE_CODE_PAGE_850: &[u8] = b"\x1bt\x02";
/// Tres renglones en blanco para las que no cortan, y corte parcial para las que sí.
const FEED_AND_CUT: &[u8] = b"\x1bd\x03\x1dVB\x00";
/// Pulso de 50 ms y descanso de 500 ms en la salida habitual del cajón (pin 2).
const OPEN_DRAWER: &[u8] = b"\x1bp\x00\x19\xfa";

/// Un ticket real no llega a esto: evita que un error gaste el rollo.
const MAX_LINES: usize = 1000;

/// Lo que la página 850 tiene del byte 128 al 255, en orden.
const CODE_PAGE_850: &str = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»\
    ░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀\
    ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u{ad}±‗¾¶§÷¸°¨·¹³²■\u{a0}";
const FIRST_EXTENDED_BYTE: usize = 128;

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Align {
    #[default]
    Left,
    Center,
    Right,
}

#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TicketLine {
    text: String,
    align: Align,
    bold: bool,
    /// Letra del doble de alto. No cambia cuántas caben en el renglón.
    tall: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Ticket {
    /// Ancho del papel en milímetros: 58 u 80.
    width: u16,
    lines: Vec<TicketLine>,
}

/// Cuántas letras caben en un renglón, o `None` si ese papel no se admite.
fn columns(width: u16) -> Option<usize> {
    match width {
        58 => Some(32),
        80 => Some(48),
        _ => None,
    }
}

/// La letra en la página 850. Una orden de control nunca pasa como texto.
fn encode(letter: char) -> Option<u8> {
    match letter {
        ' '..='~' => u8::try_from(letter).ok(),
        _ => CODE_PAGE_850
            .chars()
            .position(|known| known == letter)
            .and_then(|index| u8::try_from(FIRST_EXTENDED_BYTE + index).ok()),
    }
}

fn line_bytes(line: &TicketLine, columns: usize) -> Option<Vec<u8>> {
    let text = line.text.chars().map(encode).collect::<Option<Vec<_>>>()?;
    if text.len() > columns {
        return None;
    }
    let style = [
        0x1b,
        b'a',
        line.align as u8,
        0x1b,
        b'E',
        u8::from(line.bold),
        0x1d,
        b'!',
        u8::from(line.tall),
    ];
    Some([&style, text.as_slice(), b"\n"].concat())
}

/// El ticket en ESC/POS, o `None` si no se puede imprimir como está.
pub fn ticket_bytes(ticket: &Ticket) -> Option<Vec<u8>> {
    let columns = columns(ticket.width)?;
    if !(1..=MAX_LINES).contains(&ticket.lines.len()) {
        return None;
    }
    let mut bytes = [INITIALIZE, LEAVE_CHINESE_MODE, USE_CODE_PAGE_850].concat();
    for line in &ticket.lines {
        bytes.extend(line_bytes(line, columns)?);
    }
    bytes.extend(FEED_AND_CUT);
    Some(bytes)
}

/// El pulso que abre el cajón conectado a la impresora.
pub fn drawer_bytes() -> &'static [u8] {
    OPEN_DRAWER
}

#[cfg(test)]
pub mod tests {
    use super::*;

    const START: &[u8] = b"\x1b@\x1c.\x1bt\x02";
    const END: &[u8] = b"\x1bd\x03\x1dVB\x00";
    const PLAIN: &[u8] = b"\x1ba\x00\x1bE\x00\x1d!\x00";

    fn text(text: &str) -> TicketLine {
        TicketLine {
            text: text.into(),
            ..TicketLine::default()
        }
    }

    pub fn ticket(width: u16, lines: Vec<TicketLine>) -> Ticket {
        Ticket { width, lines }
    }

    /// Un ticket con acentos y su traducción exacta, también para la prueba por la cola.
    pub fn sample() -> (Ticket, Vec<u8>) {
        let title = TicketLine {
            align: Align::Center,
            bold: true,
            tall: true,
            ..text("Ñandú")
        };
        let total = TicketLine {
            align: Align::Right,
            ..text("$8.00")
        };
        let expected = [
            START,
            b"\x1ba\x01\x1bE\x01\x1d!\x01\xa5and\xa3\n",
            b"\x1ba\x02\x1bE\x00\x1d!\x00$8.00\n",
            END,
        ];
        (ticket(80, vec![title, total]), expected.concat())
    }

    #[test]
    fn translates_text_style_and_cut() {
        let (ticket, expected) = sample();
        assert_eq!(ticket_bytes(&ticket), Some(expected));
    }

    #[test]
    fn each_paper_has_its_own_columns() {
        for (width, columns) in [(58, 32), (80, 48)] {
            let full = "ñ".repeat(columns);
            let expected = [START, PLAIN, &vec![0xa4; columns], b"\n", END].concat();

            assert_eq!(
                ticket_bytes(&ticket(width, vec![text(&full)])),
                Some(expected)
            );
            let too_long = ticket(width, vec![text(&format!("{full}a"))]);
            assert_eq!(ticket_bytes(&too_long), None);
        }
        assert_eq!(ticket_bytes(&ticket(76, vec![text("a")])), None);
    }

    #[test]
    fn prints_every_spanish_letter() {
        let bytes: Vec<_> = "áéíóúüñÁÉÍÓÚÜÑ¿¡º°$"
            .chars()
            .map(|letter| encode(letter).expect("la letra existe"))
            .collect();
        assert_eq!(
            bytes,
            b"\xa0\x82\xa1\xa2\xa3\x81\xa4\xb5\x90\xd6\xe0\xe9\x9a\xa5\xa8\xad\xa7\xf8$"
        );
    }

    #[test]
    fn covers_the_whole_code_page() {
        assert_eq!(CODE_PAGE_850.chars().count(), 128);
        for letter in '\u{a0}'..='ÿ' {
            assert!(encode(letter).is_some(), "falta {letter}");
        }
    }

    #[test]
    fn rejects_what_it_cannot_print() {
        // Un texto con órdenes de impresora podría abrir el cajón o cambiar el ticket.
        for bad in ["a\x1bp\x00", "dos\nrenglones", "\t", "\x7f", "€", "😀"] {
            assert_eq!(
                ticket_bytes(&ticket(80, vec![text(bad)])),
                None,
                "aceptó {bad:?}"
            );
        }
        assert_eq!(ticket_bytes(&ticket(80, vec![])), None);
        let many = |count| ticket(80, (0..count).map(|_| text("a")).collect());
        assert!(ticket_bytes(&many(MAX_LINES)).is_some());
        assert_eq!(ticket_bytes(&many(MAX_LINES + 1)), None);
    }

    #[test]
    fn the_drawer_pulse_does_not_print() {
        assert_eq!(drawer_bytes(), [0x1b, 0x70, 0x00, 0x19, 0xfa]);
    }
}
