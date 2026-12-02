-- SPDX-License-Identifier: GPL-2.0-only
-- Copyright (C) 2026 Ziddan Yanuar
--
-- Bab 7, level 3 (comparison) - `less`, `equal`, `greater` from a plain `if`/`elsif` on
-- the two vectors. Verbatim from the handout.
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity comparator_3bit is
    Port ( a : in std_logic_vector (2 downto 0);
        b : in std_logic_vector (2 downto 0);
        less : out STD_LOGIC;
        equal : out STD_LOGIC;
        greater : out STD_LOGIC);
end comparator_3bit;

architecture Behavioral of comparator_3bit is
begin
    process (a,b)
    begin
        if (a > b) then
            less <= '0';
            equal <= '0';
            greater <= '1';
        elsif (a < b) then
            less <= '1';
            equal <= '0';
            greater <= '0';
        else
            less <= '0';
            equal <= '1';
            greater <= '0';
        end if;
    end process;
end Behavioral;