/**
 * Common first names in the Netherlands, for src/contact.js: "Opdrachtgever is Jan de Vries" is about a person,
 * "Opdrachtgever is Dura Vermeer" is not. Left out: names that are more often a place or a brand in this data
 * ("Marina Voorbeeldzand").
 */
export const FIRST_NAMES = `
  Aad Aafke Abdel Abdul Achmed Ad Adam Adriaan Adrie Agnes Ahmed Alain Albert Alex Alexander Alfred Ali Alwin Amber
  Amir Andre André Andrea Anita Anja Anke Anna Anne Anneke Annelies Annemarie Annemiek Annemieke Annet Annette Anouk
  Ans Anthony Antoine Antoinette Anton Antonio Appie Ariane Arie Arjan Arjen Arno Arnold Arnoud Aron Arthur Astrid
  Auke Aukje Aziz Babette Barbara Barry Bart Bas Bastiaan Beatrix Beert Ben Berend Berendina Bernard Berry Bert Bertus
  Bianca Bjorn Björn Bob Boudewijn Boy Bram Brenda Brian Britt Bryan Burak Carla Carlo Carlos Carola Carolien Caroline
  Cas Casper Cathy Cees Chantal Chantalle Charles Charlotte Chris Christa Christiaan Christian Christina Christine
  Ciska Claudia Clemens Coen Colin Conny Cor Corne Corné Cornelis Cynthia Daan Daniel Daniël Danielle Daniëlle Danique
  Danny Dave David Davy Debbie Demi Denise Dennis Derek Desiree Diana Dianne Dick Diederik Dimitri Dionne Dirk Djoerd
  Dolf Dominique Donald Donny Doreen Dorien Dylan Eddy Edgar Eduard Edward Edwin Eelco Eelke Egbert Elisabeth Elise
  Elke Ellen Elly Els Emiel Emile Emine Emma Emre Engbert Enrico Eric Erik Ernst Erwin Esther Etienne Eugene Eva
  Evelien Evelyn Evert Ewout Fabian Fatima Fedde Femke Ferdi Ferdinand Fernando Ferry Filip Fleur Floor Floris Fokke
  Folkert Francis Franciscus Frank Franka Franklin Frans Fred Frederik Freek Frits Gea Geert Geertje George Gerald
  Gerard Gerben Gerco Gerda Gerrie Gerrit Gerrit-Jan Gert Gertjan Giel Gijs Gino Glenn Govert Greet Greetje Gregory
  Guido Guus Hamza Han Hannah Hanneke Hanny Hans Harald Harm Harold Harry Hassan Heidi Hein Heleen Helma Hendrik
  Hendrikus Henk Henny Henri Henriette Henry Herbert Herman Hessel Hettie Hidde Hilde Hubert Hugo Huib Huub Ibrahim
  Ida Ignas Igor Ilona Ilse Imke Ina Inge Ingrid Irene Iris Irma Isabel Ismail Ivan Ivo Ivonne Jaap Jacco Jack Jacob
  Jacqueline Jacques James Jamie Jan Janine Janneke Jannes Janny Jarno Jason Jasper Jay Jean Jeffrey Jelle Jelmer
  Jenny Jens Jeroen Jerome Jerry Jesse Jessica Jessie Jim Jimmy Jip Jo Job Jochem Joep Joeri Joey Johan Johannes John
  Johnnie Johnny Jolanda Jolien Jonas Jonathan Jonne Joost Jordy Jorg Jorge Jorik Joris Jorn Jorrit Jos Jose José
  Josef Joshua Josine Joyce Juan Judith Jules Julia Julian Jurgen Jurjen Jurrien Justin Karel Karen Karim Karin Karl
  Kars Katja Kay Kees Kelly Kenneth Kevin Khalid Kim Kirsten Kitty Klaas Klaas-Jan Koen Kurt Kyra Lars Laura Lauren
  Laurens Leen Leendert Lennart Leo Leon Leonie Leontien Lex Lianne Lieke Liesbeth Linda Linsey Lisa Lode Loes Lonneke
  Lotte Louis Louise Luc Lucas Lucien Ludo Luke Luuk Lydia Lynn Maaike Maarten Maikel Malou Manon Marc Marcel Marcella
  Marco Marga Margot Margreet Margriet Maria Marian Marianne Marieke Marielle Mariëlle Marije Marijke Marijn Mario
  Marion Mariska Marissa Marit Marja Marjan Marjo Marjolein Marjon Mark Marleen Marlies Marloes Marlon Marlous Marnix
  Mart Marten Martien Martijn Martin Martine Mathieu Mathijs Matthias Matthijs Maud Maureen Maurice Max Maxim Mees
  Mehmet Melanie Melissa Melvin Menno Merel Merijn Micha Michael Michel Michelle Michiel Mick Mieke Miguel Mike Milan
  Milou Miranda Mirjam Mitchel Mitchell Mo Mohamed Mohammed Moniek Monique Moos Mourad Murat Mustafa Myrthe Nadia
  Nancy Naomi Natalie Natasja Nathalie Nathan Nel Nelleke Nick Nicky Nico Nicolaas Nicole Nicolette Niek Niels Nienke
  Nils Nina Noa Noah Noor Norbert Olaf Olav Oliver Omar Omer Onno Oscar Osman Otto Pablo Pascal Patricia Patrick Patty
  Paul Paula Pauline Pepijn Perry Peter Petra Petrus Philip Pien Piet Pieter Pieter-Jan Pim Quinten Quirijn Rachel
  Rachid Rafael Ralph Ramon Raymond Rein Reinder Reinier Reinoud Remco Remy Renate Rene René Rens Renske Renzo Reza
  Ria Ricardo Richard Rick Rico Riet Rik Rinus Rita Rob Robbert Robbie Robby Robert Robert-Jan Robin Roderik Rody Roel
  Roelof Roger Rogier Roland Rolf Romy Ron Ronald Roos Rosa Rosanne Rowan Roy Ruben Rudi Rudolf Rudy Rutger Ruth Ruud
  Ryan Sabine Sabrina Said Salih Sam Samantha Samir Samuel Sander Sandra Sanne Sanneke Sara Saskia Sean Sebastiaan
  Sebastian Selina Serge Sharon Sheila Sietse Sietze Silvia Simon Simona Simone Sjaak Sjaan Sjef Sjoerd Sjon Sjors
  Sofie Sophie Stan Stef Stefan Stefanie Stephan Stephanie Steve Steven Stijn Susan Susanne Suus Suzanne Sven Sybren
  Sylvia Tamara Tanja Tara Tarik Ted Teun Teunis Thea Theo Thierry Thijs Thomas Tiemen Tijmen Tim Timo Tina Tineke
  Tjeerd Tobias Tom Ton Tonnie Tonny Toon Toos Trudy Truus Twan Ursula Valerie Vera Veronique Victor Viktor Vincent
  Wally Walter Ward Wendela Wendy Werner Wesley Wessel Wiebe Wiebren Wiel Wietse Wilbert Wilco Wilfred Wilhelm Willeke
  Willem Willy Wilma Wim Winfried Wout Wouter Wouter-Jan Xander Yannick Yasmin Yassin Yorick Youri Youssef Yusuf
  Yvette Yvonne Zeger
`
  .trim()
  .split(/\s+/);
