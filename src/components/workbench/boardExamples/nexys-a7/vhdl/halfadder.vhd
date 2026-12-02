-- SPDX-License-Identifier: GPL-2.0-only
-- Copyright (C) 2026 Ziddan Yanuar
--
-- Bab 7, level 1 - the smallest component of the ALU: two bits in, sum and carry out.
-- Verbatim from the handout (fpga.acsl.my.id), so a student comparing the two sees the
-- same entity and the same port names.
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity halfadder is
    Port ( a : in STD_LOGIC;
        b : in STD_LOGIC;
        s : out STD_LOGIC;
        cout : out STD_LOGIC);
end halfadder;

architecture Behavioral of halfadder is
begin
s <= a xor b;
cout <= a and b;
end Behavioral;
