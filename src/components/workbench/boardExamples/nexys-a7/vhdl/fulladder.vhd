-- SPDX-License-Identifier: GPL-2.0-only
-- Copyright (C) 2026 Ziddan Yanuar
--
-- Bab 7, level 2 - a full adder built from two half adders, the way the handout writes
-- it: a `component` declaration and a `port map`, which is why `halfadder` has to be
-- analysed first. Verbatim from the handout.
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity fulladder is
    Port ( a : in STD_LOGIC;
        b : in STD_LOGIC;
        cin : in std_logic;
        s : out STD_LOGIC;
        cout : out STD_LOGIC);
end fulladder;

architecture Behavioral of fulladder is
component halfadder
port (a,b : in std_logic;
    s : out std_logic;
    cout : out std_logic);
end component;

signal s1,c1,c2:std_logic;
begin
ha1 : halfadder port map(a,b,s1,c1);
ha2 : halfadder port map(s1,cin,s,c2);
cout <= c1 or c2;
end Behavioral;
