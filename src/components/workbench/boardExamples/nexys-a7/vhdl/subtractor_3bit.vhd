-- SPDX-License-Identifier: GPL-2.0-only
-- Copyright (C) 2026 Ziddan Yanuar
--
-- Bab 7, level 3 (subtraction) - three full subtractors chained by their borrow.
-- Verbatim from the handout: `bin` carries the ALU's `c` in, `bout` leaves as `diff(3)`
-- after the Top Module widens the two-bit sum fields.
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity subtractor_3bit is
    Port ( a : in std_logic_vector (2 downto 0);
        b : in std_logic_vector (2 downto 0);
        bin : in STD_LOGIC;
        diff : out std_logic_vector (2 downto 0);
        bout : out STD_LOGIC);
end subtractor_3bit;

architecture Behavioral of subtractor_3bit is
component fullsubtractor is
port ( a : in std_logic;
    b : in std_logic;
    bin : in std_logic;
    diff : out std_logic;
    bout : out std_logic);
end component;

signal br0,br1: std_logic;
begin
fs1 : fullsubtractor port map (a(0),b(0),bin,diff(0),br0);
fs2 : fullsubtractor port map (a(1),b(1),br0,diff(1),br1);
fs3 : fullsubtractor port map (a(2),b(2),br1,diff(2),bout);
end Behavioral;