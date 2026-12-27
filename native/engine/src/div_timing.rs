// SPDX-License-Identifier: GPL-3.0-only
//! Clock cycles of the 68000's DIVU.W and DIVS.W with a register operand, from the flowcharts of Yacht.txt and the
//! Motorola M68000 User's Manual. The caller adds the operand's fetch time and handles a divisor of 0.

pub fn divu_cycles(dividend: u32, divisor: u32) -> i64 {
    let mut rem = dividend;
    let div = divisor & 0xffff;
    if rem >> 16 >= div {
        return 10;
    }

    let aligned_div = div << 16;
    // Entry (6) and exit (10).
    let mut cycles = 16;
    for _ in 0..15 {
        let shifted_out = rem & 0x8000_0000 != 0;
        rem <<= 1;
        if shifted_out {
            rem = rem.wrapping_sub(aligned_div);
            cycles += 4;
        } else if rem >= aligned_div {
            rem -= aligned_div;
            cycles += 6;
        } else {
            cycles += 8;
        }
    }
    cycles
}

pub fn divs_cycles(dividend: i32, divisor: i32) -> i64 {
    let s_divisor = divisor as i16;
    let neg_dividend = dividend < 0;
    let neg_divisor = s_divisor < 0;
    let mut cycles = if neg_dividend { 14 } else { 12 };

    let abs_dividend = dividend.unsigned_abs();
    let abs_divisor = s_divisor.unsigned_abs() as u32;
    if abs_dividend >> 16 >= abs_divisor {
        return cycles + 4;
    }

    // Quotient bits 15 to 1: six cycles for a 1, eight for a 0.
    let quot = abs_dividend / abs_divisor;
    cycles += 15 * 8 - 2 * (quot & 0xfffe).count_ones() as i64;

    cycles
        + 12
        + if neg_divisor {
            8
        } else if neg_dividend {
            10
        } else {
            6
        }
}
